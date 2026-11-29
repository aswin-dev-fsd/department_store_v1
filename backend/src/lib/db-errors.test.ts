import { schema } from '@ds/database';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, resetDb } from '../../test/helpers/db.js';
import { isUniqueViolation, isUniqueViolationOf, pgErrorCode } from './db-errors.js';

const { db, pool } = createTestDb();

beforeEach(async () => {
  await resetDb(db);
});

afterAll(async () => {
  await pool.end();
});

const branch = { code: 'TPR', name: 'Tiruppur', address: 'Main Road' };

describe('pgErrorCode / isUniqueViolation', () => {
  it('recognises a real unique violation raised through Drizzle (which wraps the driver error)', async () => {
    await db.insert(schema.branches).values(branch);
    const error = await db
      .insert(schema.branches)
      .values(branch)
      .then(
        () => undefined,
        (e: unknown) => e,
      );

    expect(error).toBeDefined();
    expect(pgErrorCode(error)).toBe('23505');
    expect(isUniqueViolation(error)).toBe(true);
  });

  it('does not mistake other database errors for a unique violation', async () => {
    const error = await db
      .insert(schema.branches)
      .values({ ...branch, code: 'toolong' }) // breaks the code-format CHECK constraint
      .then(
        () => undefined,
        (e: unknown) => e,
      );

    expect(pgErrorCode(error)).toBe('23514');
    expect(isUniqueViolation(error)).toBe(false);
  });

  it('is false for errors that did not come from the database', () => {
    expect(isUniqueViolation(new Error('boom'))).toBe(false);
    expect(isUniqueViolation(undefined)).toBe(false);
    expect(isUniqueViolation('23505')).toBe(false);
    expect(pgErrorCode({ cause: { cause: { code: '23505' } } })).toBe('23505');
  });
});

describe('isUniqueViolationOf', () => {
  it('names the constraint a real duplicate broke, and no other', async () => {
    await db.insert(schema.branches).values(branch);
    const error = await db
      .insert(schema.branches)
      .values(branch)
      .then(
        () => undefined,
        (e: unknown) => e,
      );

    expect(isUniqueViolationOf(error, 'branches_code_unique')).toBe(true);
    expect(isUniqueViolationOf(error, 'bills_idempotency_key_key')).toBe(false);
  });

  it('is false for a duplicate with no constraint name, and for errors that are not duplicates', () => {
    expect(isUniqueViolationOf({ code: '23505' }, 'branches_code_unique')).toBe(false);
    expect(
      isUniqueViolationOf(
        { code: '23514', constraint: 'branches_code_unique' },
        'branches_code_unique',
      ),
    ).toBe(false);
    expect(
      isUniqueViolationOf(
        { cause: { code: '23505', constraint: 'bills_idempotency_key_key' } },
        'bills_idempotency_key_key',
      ),
    ).toBe(true);
  });
});
