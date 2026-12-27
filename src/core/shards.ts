/** Which file holds the full text of a decision. 256 small files keep each opening light. */
export const SHARDS = 256;

export function shardOf(id: string): string {
  let sum = 0;
  for (const letter of id) sum = (sum * 31 + letter.charCodeAt(0)) % 65_521;
  return String(sum % SHARDS).padStart(3, '0');
}
