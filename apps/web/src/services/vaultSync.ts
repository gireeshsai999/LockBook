import { openVaultData, sealVaultData } from '../crypto/vaultCrypto';
import type { EncryptedVaultPayload, SessionState, VaultData, VaultEntry } from '../types/vault';
import { cacheEncryptedAccount } from './offlineCache';
import { callRpc } from './supabaseClient';

export function mergeVaultData(local: VaultData, remote: VaultData): VaultData {
  const catMap = new Map<string, string>();
  for (const cat of [...remote.categories, ...local.categories]) {
    const trimmed = cat.trim();
    if (trimmed && !catMap.has(trimmed.toLowerCase())) {
      catMap.set(trimmed.toLowerCase(), trimmed);
    }
  }

  const entryMap = new Map<string, VaultEntry>();
  for (const entry of remote.entries) {
    entryMap.set(entry.id, entry);
  }
  for (const localEntry of local.entries) {
    const remoteEntry = entryMap.get(localEntry.id);
    if (!remoteEntry) {
      entryMap.set(localEntry.id, localEntry);
    } else {
      const localTime = Date.parse(localEntry.updatedAt) || 0;
      const remoteTime = Date.parse(remoteEntry.updatedAt) || 0;
      if (localTime >= remoteTime) {
        entryMap.set(localEntry.id, localEntry);
      }
    }
  }

  return {
    categories: Array.from(catMap.values()),
    entries: Array.from(entryMap.values()),
  };
}

interface SaveVaultResponse {
  ok: boolean;
  version?: number;
  conflict?: boolean;
  latest_version?: number;
  latest_vault?: EncryptedVaultPayload;
}

export async function saveVaultWithConcurrency(
  session: SessionState,
  dataToSave: VaultData,
): Promise<{ version: number; data: VaultData; vault: EncryptedVaultPayload }> {
  let workingData = dataToSave;
  let expectedVersion = session.vaultVersion;
  const dek = session.dek as Uint8Array<ArrayBuffer>;

  for (let attempt = 0; attempt < 3; attempt++) {
    const sealed = await sealVaultData(session.accountId, dek, workingData);
    const res = await callRpc<SaveVaultResponse>('save_vault', {
      p_session_token: session.sessionToken,
      p_expected_version: expectedVersion,
      p_encrypted_vault: sealed,
    });

    if (res.ok && typeof res.version === 'number') {
      await cacheEncryptedAccount({
        v: 2,
        id: session.accountId,
        username: session.username,
        iter: session.iter,
        q: session.q,
        wraps: session.wraps,
        rec: null,
        vault: sealed,
        version: res.version,
      });
      return { version: res.version, data: workingData, vault: sealed };
    }

    if (res.conflict && res.latest_vault && typeof res.latest_version === 'number') {
      const remoteData = await openVaultData(session.accountId, dek, res.latest_vault);
      workingData = mergeVaultData(workingData, remoteData);
      expectedVersion = res.latest_version;
      continue;
    }

    throw new Error('Could not save vault changes.');
  }

  throw new Error('Vault sync conflict persisted after multiple retries.');
}
