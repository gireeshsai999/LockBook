-- Lockbook SQL Security Tests
-- Run against a PostgreSQL / Supabase database with 001_initial_schema.sql applied.
-- Verifies: RLS/permission denial, login exponential lockout, recovery 3-in-8h limit, and optimistic concurrency.

BEGIN;

DO $$
DECLARE
  v_id uuid := '11111111-1111-1111-1111-111111111111';
  v_res jsonb;
  v_ch_id uuid;
  v_pair integer[];
  v_pair_key text;
  v_token text;
  v_i integer;
BEGIN
  -- 1. Verify anon has NO direct table privileges
  IF has_table_privilege('anon', 'public.accounts', 'SELECT')
     OR has_table_privilege('anon', 'public.accounts', 'INSERT')
     OR has_table_privilege('anon', 'public.accounts', 'UPDATE')
     OR has_table_privilege('anon', 'public.accounts', 'DELETE') THEN
    RAISE EXCEPTION 'SECURITY FAILURE: anon has direct privileges on public.accounts';
  END IF;

  IF has_table_privilege('anon', 'public.auth_challenges', 'SELECT')
     OR has_table_privilege('anon', 'public.sessions', 'SELECT') THEN
    RAISE EXCEPTION 'SECURITY FAILURE: anon has direct privileges on auth_challenges or sessions';
  END IF;

  -- 2. Create test account via signup RPC
  v_res := public.signup(
    v_id,
    'test.user_1',
    300000,
    ARRAY['school-last', 'pet', 'trip'],
    '{"01":{"s":"s","iv":"iv","ct":"ct"},"02":{"s":"s","iv":"iv","ct":"ct"},"12":{"s":"s","iv":"iv","ct":"ct"}}'::jsonb,
    'pv_salt_test',
    'pv_hash_correct',
    '{"01":"sec_01","02":"sec_02","12":"sec_12"}'::jsonb,
    '{"q":["Question one here?","Question two here?"],"s":"rs","iv":"riv","ct":"rct","iter":600000}'::jsonb,
    'rec_secret_correct',
    '{"iv":"viv","ct":"vct"}'::jsonb
  );
  ASSERT (v_res->>'ok')::boolean = true, 'Signup should succeed';

  -- 3. Prelogin returns existence and salt
  v_res := public.prelogin('test.user_1');
  ASSERT (v_res->>'exists')::boolean = true, 'Prelogin should find account';
  ASSERT v_res->>'pv_salt' = 'pv_salt_test', 'Prelogin should return pv_salt';

  -- 4. Test 5 failed login_step1 attempts -> 30s lockout
  FOR v_i IN 1..4 LOOP
    v_res := public.login_step1('test.user_1', 'pv_hash_wrong');
    ASSERT (v_res->>'ok')::boolean = false, 'Wrong password must fail';
    ASSERT v_res->>'reason' = 'BAD_PASSWORD', 'Should report BAD_PASSWORD';
    ASSERT (v_res->>'attempts_left')::integer = (5 - v_i), 'Remaining attempts should decrement';
  END LOOP;

  -- 5th failure triggers 30s lockout
  v_res := public.login_step1('test.user_1', 'pv_hash_wrong');
  ASSERT (v_res->>'ok')::boolean = false, '5th failure must fail';
  ASSERT v_res->>'reason' = 'LOCKED', '5th failure must trigger LOCKED';
  ASSERT (v_res->>'retry_after_seconds')::integer BETWEEN 25 AND 30, '5th failure lockout should be ~30s';

  -- Even correct password must be blocked while locked
  v_res := public.login_step1('test.user_1', 'pv_hash_correct');
  ASSERT (v_res->>'ok')::boolean = false AND v_res->>'reason' = 'LOCKED', 'Locked account must reject even valid password';

  -- Simulate lockout expiry and 6th failure -> 60s lockout
  UPDATE public.accounts SET lock_until = now() - interval '1 second' WHERE id = v_id;
  v_res := public.login_step1('test.user_1', 'pv_hash_wrong');
  ASSERT v_res->>'reason' = 'LOCKED', '6th failure must re-lock';
  ASSERT (v_res->>'retry_after_seconds')::integer BETWEEN 55 AND 60, '6th failure lockout should double to ~60s';

  -- Clear lock and complete login_step1 + login_step2
  UPDATE public.accounts SET lock_until = NULL WHERE id = v_id;
  v_res := public.login_step1('test.user_1', 'pv_hash_correct');
  ASSERT (v_res->>'ok')::boolean = true, 'Step 1 should succeed after lock expires';

  v_ch_id := (v_res->>'challenge_id')::uuid;
  SELECT array_agg(x::integer) INTO v_pair FROM jsonb_array_elements_text(v_res->'pair') AS x;
  v_pair_key := v_pair[1]::text || v_pair[2]::text;

  v_res := public.login_step2(v_ch_id, 'sec_' || v_pair_key);
  ASSERT (v_res->>'ok')::boolean = true, 'Step 2 should succeed with matching auth secret';
  v_token := v_res->>'session_token';
  ASSERT v_token IS NOT NULL AND char_length(v_token) >= 32, 'Session token must be issued';

  -- Replay of same challenge_id must fail
  v_res := public.login_step2(v_ch_id, 'sec_' || v_pair_key);
  ASSERT (v_res->>'ok')::boolean = false AND v_res->>'reason' = 'CHALLENGE_INVALID', 'Challenge replay must be rejected';

  -- 5. Optimistic concurrency in save_vault
  v_res := public.save_vault(v_token, 1, '{"iv":"iv2","ct":"ct2"}'::jsonb);
  ASSERT (v_res->>'ok')::boolean = true AND (v_res->>'version')::integer = 2, 'Save with expected version 1 should bump to 2';

  v_res := public.save_vault(v_token, 1, '{"iv":"iv3","ct":"ct3"}'::jsonb);
  ASSERT (v_res->>'ok')::boolean = false AND (v_res->>'conflict')::boolean = true AND (v_res->>'latest_version')::integer = 2,
    'Save with stale version 1 must return conflict and latest version 2';

  -- 6. Recovery rate limit: 3 attempts per 8 hours
  FOR v_i IN 1..3 LOOP
    v_res := public.recover_verify_and_reset(
      v_id, 'rec_secret_wrong', 'pv_s2', 'pv_h2',
      ARRAY['school-last', 'pet', 'trip'],
      '{"01":{"s":"s","iv":"iv","ct":"ct"},"02":{"s":"s","iv":"iv","ct":"ct"},"12":{"s":"s","iv":"iv","ct":"ct"}}'::jsonb,
      '{"01":"a","02":"b","12":"c"}'::jsonb,
      '{"q":["Q1?","Q2?"],"s":"rs","iv":"riv","ct":"rct","iter":600000}'::jsonb,
      'rec_new', '{"iv":"iv4","ct":"ct4"}'::jsonb
    );
    ASSERT (v_res->>'ok')::boolean = false, 'Wrong recovery secret must fail';
    ASSERT (v_res->>'attempts_left')::integer = (3 - v_i), 'Recovery attempts_left must decrement';
  END LOOP;

  -- 4th recovery attempt (even with correct secret!) must be rate-limited
  v_res := public.recover_verify_and_reset(
    v_id, 'rec_secret_correct', 'pv_s2', 'pv_h2',
    ARRAY['school-last', 'pet', 'trip'],
    '{"01":{"s":"s","iv":"iv","ct":"ct"},"02":{"s":"s","iv":"iv","ct":"ct"},"12":{"s":"s","iv":"iv","ct":"ct"}}'::jsonb,
    '{"01":"a","02":"b","12":"c"}'::jsonb,
    '{"q":["Q1?","Q2?"],"s":"rs","iv":"riv","ct":"rct","iter":600000}'::jsonb,
    'rec_new', '{"iv":"iv4","ct":"ct4"}'::jsonb
  );
  ASSERT (v_res->>'ok')::boolean = false AND v_res->>'reason' = 'RATE_LIMITED', '4th recovery attempt in 8h must be RATE_LIMITED';

  RAISE NOTICE 'ALL LOCKBOOK SQL SECURITY TESTS PASSED';
END $$;

ROLLBACK;
