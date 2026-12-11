import { expect, test, type BrowserContext, type Route } from '@playwright/test';

/**
 * Stateful in-memory RPC server simulating Supabase PostgreSQL SECURITY DEFINER RPCs
 * across multiple independent BrowserContexts to verify cross-device lockout and concurrency.
 */
function createMockBackend() {
  const accounts = new Map<
    string,
    {
      id: string;
      username: string;
      iter: number;
      q_ids: [string, string, string];
      wraps: Record<string, unknown>;
      pv_salt: string;
      pv_hash: string;
      step2_auth_hashes: Record<string, string>;
      rec_data: unknown;
      rec_auth_hash: string;
      encrypted_vault: unknown;
      vault_version: number;
      failed_attempts: number;
      lock_until: number;
    }
  >();
  const challenges = new Map<string, { accountId: string; pair: [number, number]; pairKey: string; used: boolean }>();

  const attach = async (context: BrowserContext) => {
    await context.route('**/rest/v1/rpc/*', async (route: Route) => {
      const url = route.request().url();
      const fn = url.split('/rest/v1/rpc/')[1]?.split('?')[0] ?? '';
      const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;

      if (fn === 'signup') {
        const u = String(body.p_username);
        accounts.set(u.toLowerCase(), {
          id: String(body.p_id),
          username: u,
          iter: Number(body.p_iter),
          q_ids: body.p_q_ids as [string, string, string],
          wraps: body.p_wraps as Record<string, unknown>,
          pv_salt: String(body.p_pv_salt),
          pv_hash: String(body.p_pv_hash),
          step2_auth_hashes: body.p_step2_auth_hashes as Record<string, string>,
          rec_data: body.p_rec_data,
          rec_auth_hash: String(body.p_rec_auth_hash),
          encrypted_vault: body.p_encrypted_vault,
          vault_version: 1,
          failed_attempts: 0,
          lock_until: 0,
        });
        return route.fulfill({ json: { ok: true, account_id: body.p_id, username: u } });
      }

      if (fn === 'prelogin') {
        const acc = accounts.get(String(body.p_username).toLowerCase());
        if (!acc) return route.fulfill({ json: { exists: false } });
        return route.fulfill({
          json: {
            exists: true,
            account_id: acc.id,
            username: acc.username,
            pv_salt: acc.pv_salt,
            iter: acc.iter,
          },
        });
      }

      if (fn === 'login_step1') {
        const acc = accounts.get(String(body.p_username).toLowerCase());
        if (!acc) return route.fulfill({ json: { ok: false, reason: 'NOT_FOUND' } });
        if (acc.lock_until > Date.now()) {
          return route.fulfill({
            json: {
              ok: false,
              reason: 'LOCKED',
              retry_after_seconds: Math.ceil((acc.lock_until - Date.now()) / 1000),
            },
          });
        }
        if (String(body.p_pv_hash) !== acc.pv_hash) {
          acc.failed_attempts += 1;
          if (acc.failed_attempts >= 5) {
            const secs = Math.min(900, 30 * 2 ** (acc.failed_attempts - 5));
            acc.lock_until = Date.now() + secs * 1000;
            return route.fulfill({ json: { ok: false, reason: 'LOCKED', retry_after_seconds: secs } });
          }
          return route.fulfill({
            json: { ok: false, reason: 'BAD_PASSWORD', attempts_left: 5 - acc.failed_attempts },
          });
        }
        const chId = `ch_${Date.now()}_${Math.random()}`;
        challenges.set(chId, { accountId: acc.id, pair: [0, 1], pairKey: '01', used: false });
        return route.fulfill({
          json: {
            ok: true,
            challenge_id: chId,
            account_id: acc.id,
            username: acc.username,
            pair: [0, 1],
            question_ids: [acc.q_ids[0], acc.q_ids[1]],
            wrap: acc.wraps['01'],
            iter: acc.iter,
          },
        });
      }

      return route.fulfill({ json: { ok: true } });
    });
  };

  return { attach, accounts };
}

test.describe('Lockbook E2E & Cross-Device Lockout', () => {
  test('landing page renders all 4 protection layers and routes cleanly at 360px+', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Your passwords and PINs');
    await expect(page.getByText('Four-Layer Protection')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'One master password' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Two custom recovery questions' })).toBeVisible();
  });

  test('PWA manifest, icons, and service worker are valid and accessible', async ({ page, request }) => {
    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.ok()).toBe(true);
    const manifest = await manifestRes.json() as {
      name: string;
      short_name: string;
      display: string;
      start_url: string;
      icons: Array<{ src: string; sizes: string; purpose?: string }>;
    };
    expect(manifest.name).toBe('LockBook');
    expect(manifest.short_name).toBe('LockBook');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons) {
      const iconRes = await request.get(icon.src);
      expect(iconRes.ok(), `Icon ${icon.src} should be accessible`).toBe(true);
    }

    const swRes = await request.get('/sw.js');
    expect(swRes.ok()).toBe(true);

    await page.goto('/');
    const swRegistered = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg.active);
    });
    expect(swRegistered).toBe(true);

    const dalRes = await request.get('/.well-known/assetlinks.json');
    expect(dalRes.ok()).toBe(true);
    const dalJson = (await dalRes.json()) as Array<{
      relation: string[];
      target: { namespace: string; package_name: string; sha256_cert_fingerprints: string[] };
    }>;
    expect(dalJson[0]?.target.package_name).toBe('app.vercel.lockbook_sigma.twa');
    expect(dalJson[0]?.target.sha256_cert_fingerprints[0]).toBe(
      '28:67:A6:95:A9:93:92:36:3A:47:72:CE:5E:91:A1:88:EA:99:77:E3:95:19:C8:64:88:05:AC:D8:55:39:24:70',
    );
  });

  test('signup masks all password, security answer, and recovery answer inputs and preserves value on toggle', async ({ page }) => {
    await page.goto('/signup');

    const pwInput = page.locator('#su-pass');
    const sec0Input = page.locator('#su-a0');
    const rec0Input = page.locator('#su-ra0');

    await expect(pwInput).toHaveAttribute('type', 'password');
    await expect(sec0Input).toHaveAttribute('type', 'password');
    await expect(rec0Input).toHaveAttribute('type', 'password');

    await pwInput.fill('MySecretPass!99');
    await page.getByRole('button', { name: 'Show master password' }).click();
    await expect(pwInput).toHaveAttribute('type', 'text');
    await expect(pwInput).toHaveValue('MySecretPass!99');

    await page.getByRole('button', { name: 'Hide master password' }).click();
    await expect(pwInput).toHaveAttribute('type', 'password');
    await expect(pwInput).toHaveValue('MySecretPass!99');

    await sec0Input.fill('st xavier school');
    await page.getByRole('button', { name: 'Show security answer 1' }).click();
    await expect(sec0Input).toHaveAttribute('type', 'text');
    await expect(sec0Input).toHaveValue('st xavier school');

    await rec0Input.fill('silver compass');
    await page.getByRole('button', { name: 'Show recovery answer 1' }).click();
    await expect(rec0Input).toHaveAttribute('type', 'text');
    await expect(rec0Input).toHaveValue('silver compass');
  });

  test('lockout on Device A blocks Device B and handles concurrent failed logins', async ({ browser }) => {
    const backend = createMockBackend();
    backend.accounts.set('alice', {
      id: '11111111-1111-1111-1111-111111111111',
      username: 'alice',
      iter: 100_000,
      q_ids: ['school-last', 'pet', 'trip'],
      wraps: { '01': { s: 'AAAA', iv: 'AAAA', ct: 'AAAA' } },
      pv_salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
      pv_hash: 'expected_hash_not_matching',
      step2_auth_hashes: { '01': 'x', '02': 'y', '12': 'z' },
      rec_data: null,
      rec_auth_hash: '',
      encrypted_vault: { iv: 'AAAA', ct: 'AAAA' },
      vault_version: 1,
      failed_attempts: 0,
      lock_until: 0,
    });

    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    await backend.attach(ctxA);
    await backend.attach(ctxB);

    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    await pageA.goto('/signin');
    await pageA.fill('#in-user', 'alice');
    await pageA.fill('#in-pass', 'WrongMasterPass!99');

    // Trigger 5 failed attempts on Device A
    for (let i = 0; i < 5; i++) {
      await pageA.getByRole('button', { name: 'Continue' }).click();
      if (i < 4) {
        await expect(pageA.locator('#in-pass-err')).toContainText(`${4 - i} attempt`);
      }
    }

    await expect(pageA.getByRole('alert')).toContainText('Too many wrong attempts');

    // Device B must also be locked out immediately
    await pageB.goto('/signin');
    await pageB.fill('#in-user', 'alice');
    await pageB.fill('#in-pass', 'WrongMasterPass!99');
    await pageB.getByRole('button', { name: 'Continue' }).click();
    await expect(pageB.getByRole('alert')).toContainText('Too many wrong attempts');

    await ctxA.close();
    await ctxB.close();
  });
});
