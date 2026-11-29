import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import { t } from '../../i18n/t';
import { keyReusedMessage, keepsKey, newIdempotencyKey } from './idempotencyKey';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('newIdempotencyKey', () => {
  it('uses the browser’s randomUUID when it has one', () => {
    const source = {
      randomUUID: () => '3f2c8a1e-5b7d-4c9a-8e21-6d4f0b9a7c35' as const,
      getRandomValues: () => {
        throw new Error('not used');
      },
    };
    expect(newIdempotencyKey(source)).toBe('3f2c8a1e-5b7d-4c9a-8e21-6d4f0b9a7c35');
  });

  it('makes a version 4 UUID from random bytes on a plain-http page, where randomUUID is missing', () => {
    const source = {
      getRandomValues: <T extends ArrayBufferView | null>(array: T): T => {
        (array as unknown as Uint8Array).fill(0xff);
        return array;
      },
    };
    const key = newIdempotencyKey(source);
    expect(key).toMatch(UUID_V4);
    expect(key).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });

  it('gives a different key each time from the real browser source', () => {
    const keys = new Set(Array.from({ length: 20 }, () => newIdempotencyKey()));
    expect(keys.size).toBe(20);
    for (const key of keys) expect(key).toMatch(UUID_V4);
  });
});

describe('keepsKey', () => {
  it.each([
    ['a lost connection', new ApiError('NETWORK_ERROR', 'Could not reach the server', 0)],
    ['a server fault', new ApiError('INTERNAL_ERROR', 'Something went wrong', 500)],
    ['a stock refusal', new ApiError('INSUFFICIENT_STOCK', 'Not enough stock', 400)],
    ['a payment refusal', new ApiError('PAYMENT_MISMATCH', 'Payments differ', 400)],
    ['anything else', new Error('boom')],
  ])('keeps the draft’s key after %s, so pressing Save again is a retry', (_label, error) => {
    expect(keepsKey(error)).toBe(true);
  });

  it('gives up the key when the server says it already belongs to another bill', () => {
    expect(keepsKey(new ApiError('IDEMPOTENCY_KEY_REUSED', 'Already used', 409))).toBe(false);
  });
});

describe('keyReusedMessage', () => {
  it('names the bill that was already saved', () => {
    const error = new ApiError('IDEMPOTENCY_KEY_REUSED', 'Already used', 409, {
      billNo: 'TPR/26-27/000042',
    });
    expect(keyReusedMessage(error)).toBe(t('billing.keyReused', { billNo: 'TPR/26-27/000042' }));
    expect(keyReusedMessage(error)).toContain('TPR/26-27/000042');
  });

  it('says so without a number when the server gives none', () => {
    const error = new ApiError('IDEMPOTENCY_KEY_REUSED', 'Already used', 409);
    expect(keyReusedMessage(error)).toBe(t('billing.keyReusedNoNumber'));
  });
});
