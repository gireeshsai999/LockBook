# Lockbook Deployment Guide

Prepared for:
- **GitHub**: `gireeshsai999`
- **Supabase**: PostgreSQL + `SECURITY DEFINER` RPCs
- **Vercel**: `gireeshsai999-5412`

---

## 1. Create the Supabase Project

1. Sign in to [Supabase](https://supabase.com/dashboard).
2. Click **New project**.
3. Select your organization, enter **Name**: `lockbook`, generate a strong **Database Password** (save it in your password manager), choose your nearest **Region**, and click **Create new project**.
4. Wait ~2 minutes for provisioning to finish.
5. Go to **Project Settings → API** and copy:
   - **Project URL** (for `VITE_SUPABASE_URL`)
   - **anon public** key (for `VITE_SUPABASE_ANON_KEY`)

## 2. Run the SQL Migrations

1. In the Supabase Dashboard left sidebar, click **SQL Editor**.
2. Click **New query**.
3. Open `supabase/migrations/001_initial_schema.sql` from this repository, copy its entire contents, paste it into the SQL Editor, and click **Run**.
4. Verify it reports `Success. No rows returned`.
5. *(Optional)* To run the SQL security test suite, open `supabase/tests/security_limits.sql`, paste into a new SQL query, and click **Run** (it runs inside `BEGIN ... ROLLBACK` so it leaves no test data behind).

## 3. Push Repository to GitHub (`gireeshsai999`)

1. Go to [GitHub](https://github.com/new) while signed in as `gireeshsai999`.
2. Create a new repository named `lockbook` (do not initialize with README).
3. From your local `c:\Users\Dell\Downloads\LockBook` folder, push your local `main` branch:
   ```bash
   git remote add origin https://github.com/gireeshsai999/lockbook.git
   git push -u origin main
   ```

## 4. Connect GitHub to Vercel & Configure Environment Variables (`gireeshsai999-5412`)

1. Sign in to [Vercel](https://vercel.com) under team/account `gireeshsai999-5412`.
2. Click **Add New… → Project**.
3. Import `gireeshsai999/lockbook` from GitHub.
4. Vercel will automatically detect `vercel.json` at the repository root (`buildCommand: cd apps/web && npm run build`, `outputDirectory: apps/web/dist`). Leave **Root Directory** as `.`.
5. Expand **Environment Variables** and add exactly two variables:
   - `VITE_SUPABASE_URL` = your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase `anon public` key
6. Click **Deploy**.

## 5. Verify Production Functionality

1. Open your deployed Vercel URL (`https://lockbook-....vercel.app`).
2. Verify `/` (Landing page) loads with Midnight Vault styling and no console/CSP errors.
3. Navigate to `/signup` and create a test account.
4. Navigate to `/signin` and verify Step 1 (password) + Step 2 (2 shuffled security questions) unlock `/vault`.
5. Add an entry with PINs and a paired login, verify reveal/copy, and check `/settings` and `/recover`.
6. Verify security headers (`Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options: DENY`) in browser DevTools → Network.
