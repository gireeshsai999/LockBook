-- Lockbook Initial Schema & Server-Enforced Security RPCs
-- Zero-knowledge architecture: server never receives plaintext passwords, PINs, answers, or DEKs.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ---------------------------------------------------------------------------
-- 1. Tables (all direct access revoked from anon/authenticated; RLS enabled)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.accounts (
  id uuid PRIMARY KEY,
  username_lower text NOT NULL UNIQUE,
  username_display text NOT NULL,
  iter integer NOT NULL CHECK (iter >= 100000 AND iter <= 1000000),
  rec_iter integer NOT NULL DEFAULT 600000 CHECK (rec_iter >= 100000 AND rec_iter <= 2000000),
  q_ids text[] NOT NULL CHECK (array_length(q_ids, 1) = 3),
  wraps jsonb NOT NULL,
  pv_salt text NOT NULL,
  pv_hash text NOT NULL,
  step2_auth_hashes jsonb NOT NULL,
  rec_data jsonb,
  rec_auth_hash text,
  encrypted_vault jsonb NOT NULL,
  vault_version integer NOT NULL DEFAULT 1,
  failed_attempts integer NOT NULL DEFAULT 0,
  lock_until timestamptz,
  rec_attempts timestamptz[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT username_format CHECK (username_display ~ '^[A-Za-z0-9._-]{3,24}$')
);

CREATE TABLE IF NOT EXISTS public.auth_challenges (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('login', 'reauth')),
  pair_indices integer[] NOT NULL CHECK (array_length(pair_indices, 1) = 2),
  pair_key text NOT NULL CHECK (pair_key IN ('01', '02', '12')),
  nonce text NOT NULL,
  step1_verified boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sessions (
  token_hash text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_challenges_account ON public.auth_challenges(account_id);
CREATE INDEX IF NOT EXISTS idx_sessions_account ON public.sessions(account_id);

-- Enable RLS and deny all direct table access
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.accounts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.auth_challenges FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.sessions FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Internal Cryptographic & Lockout Helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public._sha256_hex(p_input text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = public, extensions
AS $$
  SELECT encode(extensions.digest(convert_to(p_input, 'UTF8'), 'sha256'), 'hex');
$$;

-- Constant-time equality comparison over UTF-8 bytes
CREATE OR REPLACE FUNCTION public._const_eq(p_a text, p_b text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, extensions
AS $$
DECLARE
  ba bytea;
  bb bytea;
  len integer;
  diff integer := 0;
  i integer;
BEGIN
  IF p_a IS NULL OR p_b IS NULL THEN
    RETURN false;
  END IF;
  ba := convert_to(p_a, 'UTF8');
  bb := convert_to(p_b, 'UTF8');
  len := octet_length(ba);
  IF len <> octet_length(bb) THEN
    RETURN false;
  END IF;
  FOR i IN 0..(len - 1) LOOP
    diff := diff | (get_byte(ba, i) # get_byte(bb, i));
  END LOOP;
  RETURN diff = 0;
END;
$$;

CREATE OR REPLACE FUNCTION public._mask_username(p_username text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT CASE
    WHEN char_length(p_username) <= 2 THEN substr(p_username, 1, 1) || '•'
    ELSE substr(p_username, 1, 1) || repeat('•', LEAST(5, char_length(p_username) - 2)) || right(p_username, 1)
  END;
$$;

CREATE OR REPLACE FUNCTION public._pick_pair(p_exclude_key text DEFAULT NULL)
RETURNS TABLE(pair_indices integer[], pair_key text)
LANGUAGE plpgsql
VOLATILE
SET search_path = public, extensions
AS $$
DECLARE
  pairs text[] := ARRAY['01', '02', '12'];
  candidates text[];
  chosen text;
  idx integer;
BEGIN
  IF p_exclude_key IS NOT NULL THEN
    SELECT array_agg(x) INTO candidates FROM unnest(pairs) AS x WHERE x <> p_exclude_key;
  ELSE
    candidates := pairs;
  END IF;
  idx := 1 + floor(random() * array_length(candidates, 1))::integer;
  IF idx > array_length(candidates, 1) THEN
    idx := array_length(candidates, 1);
  END IF;
  chosen := candidates[idx];
  pair_key := chosen;
  pair_indices := CASE chosen
    WHEN '01' THEN ARRAY[0, 1]
    WHEN '02' THEN ARRAY[0, 2]
    ELSE ARRAY[1, 2]
  END;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public._record_failed_attempt(p_account_id uuid)
RETURNS TABLE(failed_attempts integer, lock_until timestamptz, retry_after_seconds integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_fails integer;
  v_lock timestamptz := NULL;
  v_secs integer := 0;
BEGIN
  UPDATE public.accounts a
  SET failed_attempts = a.failed_attempts + 1,
      updated_at = now()
  WHERE a.id = p_account_id
  RETURNING a.failed_attempts INTO v_fails;

  IF v_fails >= 5 THEN
    v_secs := LEAST(900, (30 * power(2, LEAST(10, v_fails - 5)))::integer);
    v_lock := now() + make_interval(secs => v_secs);
    UPDATE public.accounts a
    SET lock_until = v_lock
    WHERE a.id = p_account_id;
  END IF;

  failed_attempts := v_fails;
  lock_until := v_lock;
  retry_after_seconds := v_secs;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public._require_session(p_session_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_hash text;
  v_account_id uuid;
BEGIN
  IF p_session_token IS NULL OR char_length(p_session_token) < 32 THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;
  v_hash := public._sha256_hex(p_session_token);
  SELECT s.account_id INTO v_account_id
  FROM public.sessions s
  WHERE s.token_hash = v_hash
    AND s.revoked_at IS NULL
    AND s.expires_at > now()
  FOR UPDATE;

  IF v_account_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  UPDATE public.sessions
  SET expires_at = now() + interval '15 minutes'
  WHERE token_hash = v_hash;

  RETURN v_account_id;
END;
$$;

REVOKE ALL ON FUNCTION public._sha256_hex(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._const_eq(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._mask_username(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._pick_pair(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._record_failed_attempt(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._require_session(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Public Authentication & Account RPCs
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.signup(
  p_id uuid,
  p_username text,
  p_iter integer,
  p_q_ids text[],
  p_wraps jsonb,
  p_pv_salt text,
  p_pv_hash text,
  p_step2_auth_hashes jsonb,
  p_rec_data jsonb,
  p_rec_auth_hash text,
  p_encrypted_vault jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_trimmed text := trim(p_username);
  v_lower text := lower(trim(p_username));
BEGIN
  IF v_trimmed !~ '^[A-Za-z0-9._-]{3,24}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Username must be 3 to 24 letters, numbers, dots, dashes or underscores.');
  END IF;

  IF EXISTS (SELECT 1 FROM public.accounts WHERE username_lower = v_lower) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'That username is already taken. Choose another.');
  END IF;

  INSERT INTO public.accounts (
    id, username_lower, username_display, iter, rec_iter, q_ids, wraps,
    pv_salt, pv_hash, step2_auth_hashes, rec_data, rec_auth_hash, encrypted_vault
  ) VALUES (
    p_id, v_lower, v_trimmed, p_iter, COALESCE((p_rec_data->>'iter')::integer, 600000), p_q_ids, p_wraps,
    p_pv_salt, public._sha256_hex(p_pv_hash),
    jsonb_build_object(
      '01', public._sha256_hex(p_step2_auth_hashes->>'01'),
      '02', public._sha256_hex(p_step2_auth_hashes->>'02'),
      '12', public._sha256_hex(p_step2_auth_hashes->>'12')
    ),
    p_rec_data,
    CASE WHEN p_rec_auth_hash IS NOT NULL THEN public._sha256_hex(p_rec_auth_hash) ELSE NULL END,
    p_encrypted_vault
  );

  RETURN jsonb_build_object('ok', true, 'account_id', p_id, 'username', v_trimmed);
END;
$$;

CREATE OR REPLACE FUNCTION public.prelogin(p_username text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_acc record;
BEGIN
  SELECT id, username_display, pv_salt, iter
  INTO v_acc
  FROM public.accounts
  WHERE username_lower = lower(trim(p_username));

  IF NOT FOUND THEN
    RETURN jsonb_build_object('exists', false);
  END IF;

  RETURN jsonb_build_object(
    'exists', true,
    'account_id', v_acc.id,
    'username', v_acc.username_display,
    'pv_salt', v_acc.pv_salt,
    'iter', v_acc.iter
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.login_step1(p_username text, p_pv_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_acc public.accounts%ROWTYPE;
  v_retry integer;
  v_fail record;
  v_pair record;
  v_challenge_id uuid;
  v_nonce text;
BEGIN
  SELECT * INTO v_acc
  FROM public.accounts
  WHERE username_lower = lower(trim(p_username))
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND');
  END IF;

  IF v_acc.lock_until IS NOT NULL AND v_acc.lock_until > now() THEN
    v_retry := GREATEST(1, ceil(extract(epoch FROM (v_acc.lock_until - now())))::integer);
    RETURN jsonb_build_object('ok', false, 'reason', 'LOCKED', 'retry_after_seconds', v_retry);
  END IF;

  IF NOT public._const_eq(public._sha256_hex(p_pv_hash), v_acc.pv_hash) THEN
    SELECT * INTO v_fail FROM public._record_failed_attempt(v_acc.id);
    IF v_fail.lock_until IS NOT NULL AND v_fail.lock_until > now() THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'LOCKED', 'retry_after_seconds', v_fail.retry_after_seconds);
    END IF;
    RETURN jsonb_build_object(
      'ok', false,
      'reason', 'BAD_PASSWORD',
      'attempts_left', GREATEST(0, 5 - v_fail.failed_attempts)
    );
  END IF;

  SELECT * INTO v_pair FROM public._pick_pair(NULL);
  v_nonce := encode(extensions.gen_random_bytes(16), 'hex');

  INSERT INTO public.auth_challenges (account_id, purpose, pair_indices, pair_key, nonce, step1_verified, expires_at)
  VALUES (v_acc.id, 'login', v_pair.pair_indices, v_pair.pair_key, v_nonce, true, now() + interval '5 minutes')
  RETURNING id INTO v_challenge_id;

  RETURN jsonb_build_object(
    'ok', true,
    'challenge_id', v_challenge_id,
    'account_id', v_acc.id,
    'username', v_acc.username_display,
    'pair', v_pair.pair_indices,
    'question_ids', ARRAY[v_acc.q_ids[v_pair.pair_indices[1] + 1], v_acc.q_ids[v_pair.pair_indices[2] + 1]],
    'wrap', v_acc.wraps->v_pair.pair_key,
    'iter', v_acc.iter
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.login_step2(p_challenge_id uuid, p_step2_auth_secret text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_ch public.auth_challenges%ROWTYPE;
  v_acc public.accounts%ROWTYPE;
  v_retry integer;
  v_fail record;
  v_pair record;
  v_next_ch uuid;
  v_token text;
  v_expires timestamptz := now() + interval '15 minutes';
BEGIN
  SELECT * INTO v_ch
  FROM public.auth_challenges
  WHERE id = p_challenge_id
  FOR UPDATE;

  IF NOT FOUND OR v_ch.purpose <> 'login' OR NOT v_ch.step1_verified OR v_ch.used_at IS NOT NULL OR v_ch.expires_at <= now() THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'CHALLENGE_INVALID');
  END IF;

  SELECT * INTO v_acc
  FROM public.accounts
  WHERE id = v_ch.account_id
  FOR UPDATE;

  IF v_acc.lock_until IS NOT NULL AND v_acc.lock_until > now() THEN
    v_retry := GREATEST(1, ceil(extract(epoch FROM (v_acc.lock_until - now())))::integer);
    RETURN jsonb_build_object('ok', false, 'reason', 'LOCKED', 'retry_after_seconds', v_retry);
  END IF;

  UPDATE public.auth_challenges SET used_at = now() WHERE id = v_ch.id;

  IF NOT public._const_eq(public._sha256_hex(p_step2_auth_secret), v_acc.step2_auth_hashes->>v_ch.pair_key) THEN
    SELECT * INTO v_fail FROM public._record_failed_attempt(v_acc.id);
    IF v_fail.lock_until IS NOT NULL AND v_fail.lock_until > now() THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'LOCKED', 'retry_after_seconds', v_fail.retry_after_seconds);
    END IF;

    SELECT * INTO v_pair FROM public._pick_pair(v_ch.pair_key);
    INSERT INTO public.auth_challenges (account_id, purpose, pair_indices, pair_key, nonce, step1_verified, expires_at)
    VALUES (v_acc.id, 'login', v_pair.pair_indices, v_pair.pair_key, encode(extensions.gen_random_bytes(16), 'hex'), true, now() + interval '5 minutes')
    RETURNING id INTO v_next_ch;

    RETURN jsonb_build_object(
      'ok', false,
      'reason', 'BAD_ANSWERS',
      'attempts_left', GREATEST(0, 5 - v_fail.failed_attempts),
      'next_challenge', jsonb_build_object(
        'challenge_id', v_next_ch,
        'pair', v_pair.pair_indices,
        'question_ids', ARRAY[v_acc.q_ids[v_pair.pair_indices[1] + 1], v_acc.q_ids[v_pair.pair_indices[2] + 1]],
        'wrap', v_acc.wraps->v_pair.pair_key
      )
    );
  END IF;

  UPDATE public.accounts
  SET failed_attempts = 0, lock_until = NULL, updated_at = now()
  WHERE id = v_acc.id;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  INSERT INTO public.sessions (token_hash, account_id, expires_at)
  VALUES (public._sha256_hex(v_token), v_acc.id, v_expires);

  RETURN jsonb_build_object(
    'ok', true,
    'session_token', v_token,
    'expires_at', v_expires,
    'account', jsonb_build_object(
      'id', v_acc.id,
      'username', v_acc.username_display,
      'iter', v_acc.iter,
      'q_ids', v_acc.q_ids,
      'wraps', v_acc.wraps,
      'has_rec', (v_acc.rec_data IS NOT NULL),
      'rec_questions', CASE WHEN v_acc.rec_data IS NOT NULL THEN v_acc.rec_data->'q' ELSE NULL END,
      'rec_data', v_acc.rec_data,
      'encrypted_vault', v_acc.encrypted_vault,
      'vault_version', v_acc.vault_version
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.logout(p_session_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF p_session_token IS NOT NULL THEN
    UPDATE public.sessions
    SET revoked_at = now()
    WHERE token_hash = public._sha256_hex(p_session_token)
      AND revoked_at IS NULL;
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.save_vault(
  p_session_token text,
  p_expected_version integer,
  p_encrypted_vault jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_account_id uuid;
  v_acc public.accounts%ROWTYPE;
BEGIN
  v_account_id := public._require_session(p_session_token);

  SELECT * INTO v_acc
  FROM public.accounts
  WHERE id = v_account_id
  FOR UPDATE;

  IF v_acc.vault_version <> p_expected_version THEN
    RETURN jsonb_build_object(
      'ok', false,
      'conflict', true,
      'latest_version', v_acc.vault_version,
      'latest_vault', v_acc.encrypted_vault
    );
  END IF;

  UPDATE public.accounts
  SET encrypted_vault = p_encrypted_vault,
      vault_version = vault_version + 1,
      updated_at = now()
  WHERE id = v_account_id
  RETURNING vault_version INTO v_acc.vault_version;

  RETURN jsonb_build_object('ok', true, 'version', v_acc.vault_version);
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Re-authentication & Sensitive Settings RPCs
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.reauth_challenge(p_session_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_account_id uuid;
  v_acc public.accounts%ROWTYPE;
  v_pair record;
  v_ch_id uuid;
BEGIN
  v_account_id := public._require_session(p_session_token);

  SELECT * INTO v_acc FROM public.accounts WHERE id = v_account_id;
  SELECT * INTO v_pair FROM public._pick_pair(NULL);

  INSERT INTO public.auth_challenges (account_id, purpose, pair_indices, pair_key, nonce, step1_verified, expires_at)
  VALUES (v_account_id, 'reauth', v_pair.pair_indices, v_pair.pair_key, encode(extensions.gen_random_bytes(16), 'hex'), true, now() + interval '5 minutes')
  RETURNING id INTO v_ch_id;

  RETURN jsonb_build_object(
    'ok', true,
    'challenge_id', v_ch_id,
    'pair', v_pair.pair_indices,
    'question_ids', ARRAY[v_acc.q_ids[v_pair.pair_indices[1] + 1], v_acc.q_ids[v_pair.pair_indices[2] + 1]],
    'wrap', v_acc.wraps->v_pair.pair_key
  );
END;
$$;

CREATE OR REPLACE FUNCTION public._verify_reauth(
  p_account_id uuid,
  p_challenge_id uuid,
  p_step2_auth_secret text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_ch public.auth_challenges%ROWTYPE;
  v_acc public.accounts%ROWTYPE;
  v_retry integer;
  v_fail record;
  v_pair record;
  v_next_ch uuid;
BEGIN
  SELECT * INTO v_ch FROM public.auth_challenges WHERE id = p_challenge_id FOR UPDATE;
  IF NOT FOUND OR v_ch.account_id <> p_account_id OR v_ch.purpose <> 'reauth' OR v_ch.used_at IS NOT NULL OR v_ch.expires_at <= now() THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'CHALLENGE_INVALID');
  END IF;

  SELECT * INTO v_acc FROM public.accounts WHERE id = p_account_id FOR UPDATE;
  IF v_acc.lock_until IS NOT NULL AND v_acc.lock_until > now() THEN
    v_retry := GREATEST(1, ceil(extract(epoch FROM (v_acc.lock_until - now())))::integer);
    RETURN jsonb_build_object('ok', false, 'reason', 'LOCKED', 'retry_after_seconds', v_retry);
  END IF;

  UPDATE public.auth_challenges SET used_at = now() WHERE id = v_ch.id;

  IF NOT public._const_eq(public._sha256_hex(p_step2_auth_secret), v_acc.step2_auth_hashes->>v_ch.pair_key) THEN
    SELECT * INTO v_fail FROM public._record_failed_attempt(v_acc.id);
    IF v_fail.lock_until IS NOT NULL AND v_fail.lock_until > now() THEN
      UPDATE public.sessions SET revoked_at = now() WHERE account_id = v_acc.id AND revoked_at IS NULL;
      RETURN jsonb_build_object('ok', false, 'reason', 'LOCKED', 'retry_after_seconds', v_fail.retry_after_seconds);
    END IF;

    SELECT * INTO v_pair FROM public._pick_pair(v_ch.pair_key);
    INSERT INTO public.auth_challenges (account_id, purpose, pair_indices, pair_key, nonce, step1_verified, expires_at)
    VALUES (v_acc.id, 'reauth', v_pair.pair_indices, v_pair.pair_key, encode(extensions.gen_random_bytes(16), 'hex'), true, now() + interval '5 minutes')
    RETURNING id INTO v_next_ch;

    RETURN jsonb_build_object(
      'ok', false,
      'reason', 'BAD_REAUTH',
      'next_challenge', jsonb_build_object(
        'challenge_id', v_next_ch,
        'pair', v_pair.pair_indices,
        'question_ids', ARRAY[v_acc.q_ids[v_pair.pair_indices[1] + 1], v_acc.q_ids[v_pair.pair_indices[2] + 1]],
        'wrap', v_acc.wraps->v_pair.pair_key
      )
    );
  END IF;

  UPDATE public.accounts SET failed_attempts = 0, lock_until = NULL WHERE id = v_acc.id;
  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public._verify_reauth(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.change_username(
  p_session_token text,
  p_challenge_id uuid,
  p_step2_auth_secret text,
  p_new_username text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_account_id uuid;
  v_trimmed text := trim(p_new_username);
  v_lower text := lower(trim(p_new_username));
  v_reauth jsonb;
BEGIN
  v_account_id := public._require_session(p_session_token);
  IF v_trimmed !~ '^[A-Za-z0-9._-]{3,24}$' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_USERNAME');
  END IF;

  IF EXISTS (SELECT 1 FROM public.accounts WHERE username_lower = v_lower AND id <> v_account_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'USERNAME_TAKEN');
  END IF;

  v_reauth := public._verify_reauth(v_account_id, p_challenge_id, p_step2_auth_secret);
  IF NOT COALESCE((v_reauth->>'ok')::boolean, false) THEN
    RETURN v_reauth;
  END IF;

  UPDATE public.accounts
  SET username_lower = v_lower, username_display = v_trimmed, updated_at = now()
  WHERE id = v_account_id;

  RETURN jsonb_build_object('ok', true, 'username', v_trimmed);
END;
$$;

CREATE OR REPLACE FUNCTION public.change_security_questions(
  p_session_token text,
  p_challenge_id uuid,
  p_step2_auth_secret text,
  p_new_q_ids text[],
  p_new_wraps jsonb,
  p_new_step2_auth_hashes jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_account_id uuid;
  v_reauth jsonb;
BEGIN
  v_account_id := public._require_session(p_session_token);
  v_reauth := public._verify_reauth(v_account_id, p_challenge_id, p_step2_auth_secret);
  IF NOT COALESCE((v_reauth->>'ok')::boolean, false) THEN
    RETURN v_reauth;
  END IF;

  UPDATE public.accounts
  SET q_ids = p_new_q_ids,
      wraps = p_new_wraps,
      step2_auth_hashes = jsonb_build_object(
        '01', public._sha256_hex(p_new_step2_auth_hashes->>'01'),
        '02', public._sha256_hex(p_new_step2_auth_hashes->>'02'),
        '12', public._sha256_hex(p_new_step2_auth_hashes->>'12')
      ),
      updated_at = now()
  WHERE id = v_account_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.change_recovery_questions(
  p_session_token text,
  p_challenge_id uuid,
  p_step2_auth_secret text,
  p_new_rec_data jsonb,
  p_new_rec_auth_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_account_id uuid;
  v_reauth jsonb;
BEGIN
  v_account_id := public._require_session(p_session_token);
  v_reauth := public._verify_reauth(v_account_id, p_challenge_id, p_step2_auth_secret);
  IF NOT COALESCE((v_reauth->>'ok')::boolean, false) THEN
    RETURN v_reauth;
  END IF;

  UPDATE public.accounts
  SET rec_data = p_new_rec_data,
      rec_auth_hash = public._sha256_hex(p_new_rec_auth_hash),
      rec_attempts = '{}',
      updated_at = now()
  WHERE id = v_account_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.change_master_password(
  p_session_token text,
  p_old_auth_secrets jsonb,
  p_new_pv_salt text,
  p_new_pv_hash text,
  p_new_wraps jsonb,
  p_new_step2_auth_hashes jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_account_id uuid;
  v_acc public.accounts%ROWTYPE;
  v_retry integer;
  v_fail record;
BEGIN
  v_account_id := public._require_session(p_session_token);

  SELECT * INTO v_acc FROM public.accounts WHERE id = v_account_id FOR UPDATE;
  IF v_acc.lock_until IS NOT NULL AND v_acc.lock_until > now() THEN
    v_retry := GREATEST(1, ceil(extract(epoch FROM (v_acc.lock_until - now())))::integer);
    RETURN jsonb_build_object('ok', false, 'reason', 'LOCKED', 'retry_after_seconds', v_retry);
  END IF;

  IF NOT (
    public._const_eq(public._sha256_hex(p_old_auth_secrets->>'01'), v_acc.step2_auth_hashes->>'01') AND
    public._const_eq(public._sha256_hex(p_old_auth_secrets->>'02'), v_acc.step2_auth_hashes->>'02') AND
    public._const_eq(public._sha256_hex(p_old_auth_secrets->>'12'), v_acc.step2_auth_hashes->>'12')
  ) THEN
    SELECT * INTO v_fail FROM public._record_failed_attempt(v_acc.id);
    IF v_fail.lock_until IS NOT NULL AND v_fail.lock_until > now() THEN
      UPDATE public.sessions SET revoked_at = now() WHERE account_id = v_acc.id AND revoked_at IS NULL;
      RETURN jsonb_build_object('ok', false, 'reason', 'LOCKED', 'retry_after_seconds', v_fail.retry_after_seconds);
    END IF;
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_CREDENTIALS');
  END IF;

  UPDATE public.accounts
  SET pv_salt = p_new_pv_salt,
      pv_hash = public._sha256_hex(p_new_pv_hash),
      wraps = p_new_wraps,
      step2_auth_hashes = jsonb_build_object(
        '01', public._sha256_hex(p_new_step2_auth_hashes->>'01'),
        '02', public._sha256_hex(p_new_step2_auth_hashes->>'02'),
        '12', public._sha256_hex(p_new_step2_auth_hashes->>'12')
      ),
      failed_attempts = 0,
      lock_until = NULL,
      updated_at = now()
  WHERE id = v_account_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_account(
  p_session_token text,
  p_challenge_id uuid,
  p_step2_auth_secret text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_account_id uuid;
  v_reauth jsonb;
BEGIN
  v_account_id := public._require_session(p_session_token);
  v_reauth := public._verify_reauth(v_account_id, p_challenge_id, p_step2_auth_secret);
  IF NOT COALESCE((v_reauth->>'ok')::boolean, false) THEN
    RETURN v_reauth;
  END IF;

  DELETE FROM public.accounts WHERE id = v_account_id;
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Account Recovery RPCs (3 attempts per 8 hours enforced server-side)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.recover_list_masked()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object('account_id', id, 'masked_username', public._mask_username(username_display))
      ORDER BY username_lower
    ),
    '[]'::jsonb
  )
  FROM public.accounts
  WHERE rec_data IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.recover_lookup(p_username text DEFAULT NULL, p_account_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_acc public.accounts%ROWTYPE;
  v_recent timestamptz[];
  v_left integer;
  v_wait_mins integer := 0;
BEGIN
  IF p_account_id IS NOT NULL THEN
    SELECT * INTO v_acc FROM public.accounts WHERE id = p_account_id FOR UPDATE;
  ELSE
    SELECT * INTO v_acc FROM public.accounts WHERE username_lower = lower(trim(p_username)) FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  IF v_acc.rec_data IS NULL THEN
    RETURN jsonb_build_object('found', true, 'has_rec', false);
  END IF;

  SELECT COALESCE(array_agg(t ORDER BY t ASC), '{}')
  INTO v_recent
  FROM unnest(v_acc.rec_attempts) AS t
  WHERE t > now() - interval '8 hours';

  UPDATE public.accounts SET rec_attempts = v_recent WHERE id = v_acc.id;

  v_left := GREATEST(0, 3 - COALESCE(array_length(v_recent, 1), 0));
  IF v_left = 0 THEN
    v_wait_mins := GREATEST(1, ceil(extract(epoch FROM ((v_recent[1] + interval '8 hours') - now())) / 60.0)::integer);
    RETURN jsonb_build_object(
      'found', true,
      'has_rec', true,
      'attempts_left', 0,
      'retry_after_minutes', v_wait_mins
    );
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'has_rec', true,
    'account_id', v_acc.id,
    'masked_username', public._mask_username(v_acc.username_display),
    'rec_data', v_acc.rec_data,
    'encrypted_vault', v_acc.encrypted_vault,
    'attempts_left', v_left
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.recover_verify_and_reset(
  p_account_id uuid,
  p_rec_auth_secret text,
  p_new_pv_salt text,
  p_new_pv_hash text,
  p_new_q_ids text[],
  p_new_wraps jsonb,
  p_new_step2_auth_hashes jsonb,
  p_new_rec_data jsonb,
  p_new_rec_auth_hash text,
  p_new_encrypted_vault jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_acc public.accounts%ROWTYPE;
  v_recent timestamptz[];
  v_left integer;
  v_wait_mins integer;
BEGIN
  SELECT * INTO v_acc FROM public.accounts WHERE id = p_account_id FOR UPDATE;
  IF NOT FOUND OR v_acc.rec_data IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND');
  END IF;

  SELECT COALESCE(array_agg(t ORDER BY t ASC), '{}')
  INTO v_recent
  FROM unnest(v_acc.rec_attempts) AS t
  WHERE t > now() - interval '8 hours';

  IF COALESCE(array_length(v_recent, 1), 0) >= 3 THEN
    v_wait_mins := GREATEST(1, ceil(extract(epoch FROM ((v_recent[1] + interval '8 hours') - now())) / 60.0)::integer);
    RETURN jsonb_build_object('ok', false, 'reason', 'RATE_LIMITED', 'attempts_left', 0, 'retry_after_minutes', v_wait_mins);
  END IF;

  IF NOT public._const_eq(public._sha256_hex(p_rec_auth_secret), v_acc.rec_auth_hash) THEN
    v_recent := array_append(v_recent, now());
    UPDATE public.accounts SET rec_attempts = v_recent WHERE id = v_acc.id;
    v_left := GREATEST(0, 3 - array_length(v_recent, 1));
    v_wait_mins := CASE WHEN v_left = 0 THEN GREATEST(1, ceil(extract(epoch FROM ((v_recent[1] + interval '8 hours') - now())) / 60.0)::integer) ELSE 0 END;
    RETURN jsonb_build_object('ok', false, 'reason', 'BAD_RECOVERY_ANSWERS', 'attempts_left', v_left, 'retry_after_minutes', v_wait_mins);
  END IF;

  UPDATE public.accounts
  SET pv_salt = p_new_pv_salt,
      pv_hash = public._sha256_hex(p_new_pv_hash),
      q_ids = p_new_q_ids,
      wraps = p_new_wraps,
      step2_auth_hashes = jsonb_build_object(
        '01', public._sha256_hex(p_new_step2_auth_hashes->>'01'),
        '02', public._sha256_hex(p_new_step2_auth_hashes->>'02'),
        '12', public._sha256_hex(p_new_step2_auth_hashes->>'12')
      ),
      rec_data = p_new_rec_data,
      rec_auth_hash = public._sha256_hex(p_new_rec_auth_hash),
      encrypted_vault = p_new_encrypted_vault,
      vault_version = vault_version + 1,
      failed_attempts = 0,
      lock_until = NULL,
      rec_attempts = '{}',
      updated_at = now()
  WHERE id = v_acc.id;

  UPDATE public.sessions SET revoked_at = now() WHERE account_id = v_acc.id AND revoked_at IS NULL;

  RETURN jsonb_build_object('ok', true, 'username', v_acc.username_display);
END;
$$;

-- Grant execute only on public RPCs to anon & authenticated
GRANT EXECUTE ON FUNCTION public.signup(uuid, text, integer, text[], jsonb, text, text, jsonb, jsonb, text, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prelogin(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.login_step1(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.login_step2(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.logout(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_vault(text, integer, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reauth_challenge(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_username(text, uuid, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_security_questions(text, uuid, text, text[], jsonb, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_recovery_questions(text, uuid, text, jsonb, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_master_password(text, jsonb, text, text, jsonb, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_account(text, uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recover_list_masked() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recover_lookup(text, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recover_verify_and_reset(uuid, text, text, text, text[], jsonb, jsonb, jsonb, text, jsonb) TO anon, authenticated;
