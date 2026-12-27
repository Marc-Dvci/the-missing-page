/** Marks a text as written by this server, so that only such texts can enter the shared memory. */

async function keyFrom(secret: string): Promise<CryptoKey> {
  const bytes = new TextEncoder().encode(`the-missing-page lesson ${secret}`);
  return crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

const bytesOf = (parts: readonly string[]): Uint8Array<ArrayBuffer> => new TextEncoder().encode(JSON.stringify(parts));

export async function seal(secret: string, parts: readonly string[]): Promise<string> {
  const mark = await crypto.subtle.sign('HMAC', await keyFrom(secret), bytesOf(parts));
  return [...new Uint8Array(mark)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function sealed(secret: string, parts: readonly string[], mark: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(mark)) return false;
  const bytes = Uint8Array.from(mark.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
  return crypto.subtle.verify('HMAC', await keyFrom(secret), bytes, bytesOf(parts));
}
