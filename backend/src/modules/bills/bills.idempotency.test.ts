// Saving a bill is safe to retry (D-35): the counter sends one idempotency key per draft, so a
// save whose reply was lost can be sent again without making a second bill or taking the stock
// out twice.
import { financialYear } from '@ds/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { expectAudit } from '../../../test/helpers/audit.js';
import { createTestDb, resetDb } from '../../../test/helpers/db.js';
import {
  cookieFor,
  createBranch,
  createItem,
  createUser,
  mapUser,
} from '../../../test/helpers/fixtures.js';
import {
  assertLedgerMatchesStock,
  seedOpeningStock,
  stockOf,
} from '../../../test/helpers/ledger.js';
import { createApp } from '../../app.js';

const { db, pool } = createTestDb({ max: 20 });
const app = createApp({ db });
const URL = '/api/v1/bills';

const KEY = '3f2c8a1e-5b7d-4c9a-8e21-6d4f0b9a7c35';

beforeEach(async () => {
  await resetDb(db);
});

afterAll(async () => {
  await pool.end();
});

interface Counter {
  userId: number;
  branchId: number;
  cookie: string;
  rice: number;
  oil: number;
}

/** A cashier at a branch with Rice ₹650 and Oil ₹145.50, `stock` packs of each. */
async function counter(code = 'TPR', stock = 100): Promise<Counter> {
  const branchId = await createBranch(pool, { code });
  const userId = await createUser(pool, { role: 'cashier' });
  await mapUser(pool, userId, branchId);
  const item = async (itemCode: string, price: number) => {
    const id = await createItem(pool, branchId, {
      code: itemCode,
      mrpPaise: price,
      sellingPricePaise: price,
    });
    await seedOpeningStock(pool, { branchId, itemId: id, userId, quantity: stock });
    return id;
  };
  return {
    userId,
    branchId,
    cookie: await cookieFor(db, userId, branchId),
    rice: await item('R10', 65000),
    oil: await item('O1', 14550),
  };
}

/** A second cashier at the same counter's branch, selling the same items. */
async function colleagueOf(c: Counter): Promise<Counter> {
  const userId = await createUser(pool, { role: 'cashier' });
  await mapUser(pool, userId, c.branchId);
  return { ...c, userId, cookie: await cookieFor(db, userId, c.branchId) };
}

/**
 * Rice ×1 and Oil ×2, ₹941 paid exactly in cash, with the given key; `null` sends no key at all.
 * (`undefined` would not do: a default parameter takes over when undefined is passed.)
 */
function draft(c: Counter, key: string | null = KEY) {
  return {
    lines: [
      { itemId: c.rice, quantity: 1, discountPaise: 0 },
      { itemId: c.oil, quantity: 2, discountPaise: 0 },
    ],
    payments: [{ mode: 'cash', amountPaise: 94100 }],
    roundOff: false,
    ...(key !== null && { idempotencyKey: key }),
  };
}

function save(c: Counter, body: unknown) {
  return request(app)
    .post(URL)
    .set('Cookie', c.cookie)
    .send(body as object);
}

async function counts() {
  const { rows } = await pool.query(
    `select (select count(*) from bills)::int as bills,
            (select count(*) from bill_lines)::int as lines,
            (select count(*) from bill_payments)::int as payments,
            (select count(*) from stock_movements where type = 'sale')::int as sales,
            (select count(*) from audit_logs where action = 'bill.create')::int as audits`,
  );
  return rows[0] as Record<string, number>;
}

const fy = () => financialYear(new Date());
const billNo = (seq: number) => `TPR/${fy()}/${String(seq).padStart(6, '0')}`;

async function ledgerOk(c: Counter): Promise<void> {
  await assertLedgerMatchesStock(pool, c.rice);
  await assertLedgerMatchesStock(pool, c.oil);
}

describe('POST /bills with an idempotency key (D-35)', () => {
  it('saves once: the same key again answers 200 with the same bill, one set of movements and one audit row', async () => {
    const c = await counter();

    const first = await save(c, draft(c));
    const again = await save(c, draft(c));

    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.data).toEqual(first.body.data);
    expect(first.body.data.billNo).toBe(billNo(1));
    expect(await counts()).toEqual({ bills: 1, lines: 2, payments: 1, sales: 2, audits: 1 });
    expect([await stockOf(pool, c.rice), await stockOf(pool, c.oil)]).toEqual([99, 98]);
    await ledgerOk(c);

    const audit = await expectAudit(db, {
      action: 'bill.create',
      entity: 'bill',
      entityId: first.body.data.id,
      actorId: c.userId,
    });
    expect(audit.after).toMatchObject({ billNo: billNo(1), idempotencyKey: KEY });
    const { rows } = await pool.query('select idempotency_key::text as key from bills');
    expect(rows).toEqual([{ key: KEY }]);
  });

  it('wastes no number: the next bill after a retry is 000002', async () => {
    const c = await counter();
    await save(c, draft(c));
    await save(c, draft(c));

    const next = await save(c, draft(c, '9b1d4e7a-2c3f-4a5b-9c8d-1e2f3a4b5c6d'));

    expect(next.status).toBe(201);
    expect(next.body.data.billNo).toBe(billNo(2));
  });

  it('matches the key in any letter case', async () => {
    const c = await counter();
    const first = await save(c, draft(c));

    const again = await save(c, draft(c, KEY.toUpperCase()));

    expect(again.status).toBe(200);
    expect(again.body.data.id).toBe(first.body.data.id);
    expect((await counts()).bills).toBe(1);
  });

  it('answers the bill as it is now: a retry after a cancel shows it cancelled, and stock stays back', async () => {
    const c = await counter();
    const first = await save(c, draft(c));
    await request(app)
      .post(`${URL}/${first.body.data.id}/cancel`)
      .set('Cookie', c.cookie)
      .send({ reason: 'Customer changed mind' });

    const again = await save(c, draft(c));

    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ id: first.body.data.id, status: 'cancelled' });
    expect([await stockOf(pool, c.rice), await stockOf(pool, c.oil)]).toEqual([100, 100]);
    expect((await counts()).bills).toBe(1);
  });

  it('leaves the key free when the first save was refused, so the corrected bill saves', async () => {
    const c = await counter();
    const wrongPayment = { ...draft(c), payments: [{ mode: 'cash', amountPaise: 90000 }] };

    const refused = await save(c, wrongPayment);
    const corrected = await save(c, draft(c));

    expect([refused.status, refused.body.error.code]).toEqual([400, 'PAYMENT_MISMATCH']);
    expect(corrected.status).toBe(201);
    expect(corrected.body.data.billNo).toBe(billNo(1));
  });

  it('still saves bills sent without a key, each as its own bill', async () => {
    const c = await counter();

    const a = await save(c, draft(c, null));
    const b = await save(c, draft(c, null));

    expect([a.status, b.status]).toEqual([201, 201]);
    expect((await counts()).bills).toBe(2);
    const { rows } = await pool.query('select idempotency_key from bills');
    expect(rows).toEqual([{ idempotency_key: null }, { idempotency_key: null }]);
  });
});

describe('a key that belongs to another bill', () => {
  it('refuses a different bill under the same key with 409 IDEMPOTENCY_KEY_REUSED naming the saved bill', async () => {
    const c = await counter();
    await save(c, draft(c));
    const edited = {
      ...draft(c),
      lines: [{ itemId: c.rice, quantity: 1, discountPaise: 0 }],
      payments: [{ mode: 'cash', amountPaise: 65000 }],
    };

    const res = await save(c, edited);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(res.body.error.details).toEqual({ billNo: billNo(1) });
    expect(await counts()).toEqual({ bills: 1, lines: 2, payments: 1, sales: 2, audits: 1 });
    expect([await stockOf(pool, c.rice), await stockOf(pool, c.oil)]).toEqual([99, 98]);
  });

  it.each([
    ['the rounding choice', { roundOff: true }],
    ['the customer', { customer: { phone: '9876543210' } }],
  ])('counts a change of %s as a different bill', async (_label, change) => {
    const c = await counter();
    await save(c, draft(c));

    const res = await save(c, { ...draft(c), ...change });

    expect([res.status, res.body.error?.code]).toEqual([409, 'IDEMPOTENCY_KEY_REUSED']);
    expect((await counts()).bills).toBe(1);
  });

  it("refuses another cashier of the same branch with 409, naming the branch's bill", async () => {
    const c = await counter();
    await save(c, draft(c));
    const other = await colleagueOf(c);

    const res = await save(other, draft(other));

    expect([res.status, res.body.error.code]).toEqual([409, 'IDEMPOTENCY_KEY_REUSED']);
    expect(res.body.error.details).toEqual({ billNo: billNo(1) });
    expect((await counts()).bills).toBe(1);
  });

  it("refuses the key at another branch with 409, without showing that branch's bill", async () => {
    const tpr = await counter('TPR');
    const cbe = await counter('CBE');
    const saved = await save(tpr, draft(tpr));

    const res = await save(cbe, draft(cbe));

    expect([res.status, res.body.error.code]).toEqual([409, 'IDEMPOTENCY_KEY_REUSED']);
    expect(res.body.error.details).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain(saved.body.data.billNo);
    expect((await counts()).bills).toBe(1);
    expect([await stockOf(pool, cbe.rice), await stockOf(pool, cbe.oil)]).toEqual([100, 100]);
  });
});

describe('concurrency', () => {
  // The same draft sent twice at once, as a double press or a retry racing the first request
  const runs = Array.from({ length: 10 }, (_, run) => run + 1);

  it.each(runs)(
    'the same key twice at once: one 201, one 200, one bill, stock out once (run %i)',
    async () => {
      const c = await counter();

      const [a, b] = await Promise.all([save(c, draft(c)), save(c, draft(c))]);

      expect([a.status, b.status].sort(), JSON.stringify([a.body, b.body])).toEqual([200, 201]);
      expect(a.body.data).toEqual(b.body.data);
      expect(a.body.data.billNo).toBe(billNo(1));
      expect(await counts()).toEqual({ bills: 1, lines: 2, payments: 1, sales: 2, audits: 1 });
      expect([await stockOf(pool, c.rice), await stockOf(pool, c.oil)]).toEqual([99, 98]);
      await ledgerOk(c);
      // The losing attempt's number was rolled back: no gap before the next bill
      const next = await save(c, draft(c, '9b1d4e7a-2c3f-4a5b-9c8d-1e2f3a4b5c6d'));
      expect(next.body.data.billNo).toBe(billNo(2));
    },
  );

  it('the same key five times at once: one 201, four 200, one bill', async () => {
    const c = await counter();

    const responses = await Promise.all(Array.from({ length: 5 }, () => save(c, draft(c))));

    expect(responses.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 201]);
    expect(new Set(responses.map((r) => r.body.data.id)).size).toBe(1);
    expect(await counts()).toEqual({ bills: 1, lines: 2, payments: 1, sales: 2, audits: 1 });
    await ledgerOk(c);
  });
});
