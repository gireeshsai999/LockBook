# Lockbook Security Architecture & Threat Model

## Cryptographic Design
- **Vault Encryption Key (DEK)**: Random 32-byte key generated via `crypto.getRandomValues`.
- **Vault Payload Encryption**: AES-256-GCM with a fresh 12-byte random IV per save and Additional Authenticated Data (`lockbook|<account_id>`).
- **Key Derivation & Separation**:
  - **Step 1 Verifier**: `PBKDF2-SHA256(300,000, "pv\x02" + NFKC(pw), salt)` → `HKDF-SHA256("lockbook-pv-auth-v2")` → `pvHash`.
  - **Step 2 Pair Wraps (`01`, `02`, `12`)**: `PBKDF2-SHA256(300,000, NFKC(pw) + "\x01" + norm(a_i) + "\x01" + norm(a_j), salt)` → `HKDF-SHA256` deriving two independent keys:
    - `wrapKey` (`info: "lockbook-wrap-enc-v2"`): AES-256-GCM key wrapping the 32-byte DEK.
    - `step2AuthSecret` (`info: "lockbook-wrap-auth-v2"`): 256-bit authentication proof verified server-side.
  - **Recovery Wrap**: `PBKDF2-SHA256(600,000, "recovery\x01" + norm(r_0) + "\x01" + norm(r_1), salt)` → `HKDF-SHA256` deriving `recKey` and `recAuthSecret`.
- **Replay Protection**: `auth_challenges` are single-use (`used_at`), bound to `account_id` and `pair`, and expire in 5 minutes.
- **Session Tokens**: Random 32-byte tokens stored as SHA-256 hashes in `sessions` with a sliding 15-minute expiration.

## Threat Model & Tradeoffs
- **Database Leak**: Attackers obtain `pv_hash` and `step2_auth_hashes` (protected by 300k PBKDF2) plus AES-256-GCM ciphertext. Weak master passwords or predictable security answers could be targeted offline.
- **Browser Runtime**: Decrypted vault contents exist in JS heap while unlocked; auto-lock clears session state after 3 minutes of inactivity.
- **Clipboard**: Copied credentials are overwritten with `' '` after 25 seconds where browser permissions allow.
