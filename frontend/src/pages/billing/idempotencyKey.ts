import { ApiError } from '../../api/client';
import { t } from '../../i18n/t';

// Saving a bill is safe to retry (D-35): each bill draft carries one random key, sent with every
// save of it. If the connection drops after the server saved the bill, pressing Save again sends
// the same key and gets that bill back instead of a second one. The key is replaced only after a
// save succeeds, or when the server says it already belongs to another bill.

/** What a key is made from: the browser's crypto, which may lack randomUUID. */
export interface RandomSource {
  randomUUID?: () => string;
  getRandomValues<T extends ArrayBufferView | null>(array: T): T;
}

/**
 * A new random key for a bill draft, a version 4 UUID. Uses `crypto.randomUUID` where the browser
 * offers it; a page served over plain http on the shop network does not, so the key is then built
 * from `crypto.getRandomValues`, which every browser has.
 */
export function newIdempotencyKey(source: RandomSource = globalThis.crypto): string {
  if (typeof source.randomUUID === 'function') return source.randomUUID();
  const bytes = source.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // RFC 9562 variant
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Whether the draft keeps its key after a failed save. It does after any failure, a lost
 * connection above all, so the next Save is recognised as a retry; it does not once the server
 * says the key already belongs to another bill.
 */
export function keepsKey(error: unknown): boolean {
  return !(error instanceof ApiError && error.code === 'IDEMPOTENCY_KEY_REUSED');
}

/** What the cashier is told when the key already belongs to a saved bill, naming that bill. */
export function keyReusedMessage(error: ApiError): string {
  const details = error.details as { billNo?: unknown } | undefined;
  return typeof details?.billNo === 'string'
    ? t('billing.keyReused', { billNo: details.billNo })
    : t('billing.keyReusedNoNumber');
}
