export type PairKey = '01' | '02' | '12';

export type PairIndices = [0 | 1 | 2, 0 | 1 | 2];

export type FieldKind = 'username' | 'password' | 'extra';

export interface VaultField {
  id: string;
  label: string;
  value: string;
  secret: boolean;
  kind: FieldKind;
  group?: string;
  part?: 'u' | 'p';
  gname?: string;
}

export interface VaultEntry {
  id: string;
  name: string;
  category: string;
  purpose: string;
  fields: VaultField[];
  createdAt: string;
  updatedAt: string;
}

export interface VaultData {
  entries: VaultEntry[];
  categories: string[];
}

export interface WrapPayload {
  s: string;
  iv: string;
  ct: string;
}

export interface EncryptedVaultPayload {
  iv: string;
  ct: string;
}

export interface PasswordVerifier {
  s: string;
  h: string;
}

export interface RecoveryPayload {
  q: [string, string];
  s: string;
  iv: string;
  ct: string;
  iter: number;
  tries?: number[];
}

export interface BackupAccountRecord {
  v: 1 | 2;
  id: string;
  username: string;
  iter: number;
  q: [string, string, string];
  wraps: Record<PairKey, WrapPayload>;
  pv?: PasswordVerifier;
  rec: RecoveryPayload | null;
  vault: EncryptedVaultPayload;
  created?: string;
  version?: number;
}

export interface SessionState {
  accountId: string;
  username: string;
  iter: number;
  q: [string, string, string];
  wraps: Record<PairKey, WrapPayload>;
  recQuestions: [string, string] | null;
  hasRec: boolean;
  dek: Uint8Array;
  data: VaultData;
  sealedVault: EncryptedVaultPayload;
  vaultVersion: number;
  sessionToken: string;
  expiresAt: string;
  offline: boolean;
}

export type HealthFlag = 'Reused' | 'Weak' | 'Old';
