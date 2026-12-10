const enc = new TextEncoder();
const dec = new TextDecoder();

export function utf8Encode(value: string): Uint8Array<ArrayBuffer> {
  const encoded = enc.encode(value);
  const out = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  out.set(encoded);
  return out;
}

export function utf8Decode(bytes: BufferSource): string {
  return dec.decode(bytes);
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buf = new Uint8Array(new ArrayBuffer(length));
  crypto.getRandomValues(buf);
  return buf;
}

export function randomInt(maxExclusive: number): number {
  if (maxExclusive <= 0 || !Number.isInteger(maxExclusive)) {
    throw new RangeError('maxExclusive must be a positive integer');
  }
  const arr = new Uint32Array(1);
  const limit = Math.floor(4294967296 / maxExclusive) * maxExclusive;
  do {
    crypto.getRandomValues(arr);
  } while ((arr[0] ?? 0) >= limit);
  return (arr[0] ?? 0) % maxExclusive;
}

export function shuffleArray<T>(items: readonly T[]): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) {
    throw new Error('Invalid base64 encoding');
  }
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function generateId(): string {
  return toBase64(randomBytes(9)).replace(/[+/=]/g, 'x');
}

export function normalizeAnswer(input: string): string {
  return String(input)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function constantTimeEqual(a: Uint8Array | null, b: Uint8Array | null): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function maskUsername(username: string): string {
  if (username.length <= 2) return `${username[0] ?? '?'}•`;
  return `${username[0]}•${'•'.repeat(Math.min(5, username.length - 3))}${username.slice(-1)}`;
}
