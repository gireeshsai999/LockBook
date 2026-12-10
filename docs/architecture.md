# Lockbook Architecture

## Frontend (`apps/web`)
- **Framework**: React 19 + TypeScript + Vite + Tailwind CSS v4.
- **UI Primitives**: Radix UI (`Dialog`, `Accordion`, `Toast`) + Framer Motion (`MotionConfig reducedMotion="user"`) + `lucide-react`.
- **Routing**: Lightweight `RouterContext` supporting `/`, `/signin`, `/signup`, `/recover`, `/vault`, `/settings`, `/security`, and `/privacy` with authenticated route guards.
- **State**: React Context (`SessionContext`, `ThemeContext`, `ToastContext`, `RouterContext`) — zero external state libraries.

## Backend (`supabase/`)
- **Zero Direct Table Access**: `accounts`, `auth_challenges`, and `sessions` have RLS enabled and all `PUBLIC`/`anon`/`authenticated` privileges revoked.
- **RPC Interface**: All operations execute through `SECURITY DEFINER` functions with `SET search_path = public, extensions` and `FOR UPDATE` row locking.
- **Optimistic Concurrency**: `save_vault` checks `vault_version = p_expected_version`. On mismatch, the client decrypts the latest server vault, merges entries by `id` and `updatedAt`, re-encrypts, and retries.
