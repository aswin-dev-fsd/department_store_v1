import { financialYear, roundToRupee } from '@ds/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, resetDb } from '../../test/helpers/db.js';
import { createUser } from '../../test/helpers/fixtures.js';
import { verifyPassword } from '../modules/auth/auth.service.js';
import { seedVolume, VOLUME_PASSWORD } from './seed-volume.js';

const { db, pool } = createTestDb();
// A small volume: the same SQL as the full run, in seconds
const SMALL = { nodeEnv: 'test', items: 60, bills: 400, customers: 30, days: 40 };
const NOW = new Date('2026-04-20T06:30:00Z'); // 12:00 IST; 40 days back crosses 1 April (a new FY)

beforeEach(async () => {
  await resetDb(db);
});

afterAll(async () => {
  await pool.end();
});

async function rows<T>(query: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(query, params)).rows as T[];
}

describe('seedVolume', () => {
  it('creates the asked-for volume in one branch, over the days ending yesterday', async () => {
    const result = await seedVolume(db, { ...SMALL, now: NOW });

    expect(result).toMatchObject({
      items: 60,
      bills: 400,
      customers: 30,
      firstDate: '2026-03-11',
      lastDate: '2026-04-19',
    });
    expect(result.billLines).toBeGreaterThanOrEqual(400);
    expect(result.billLines).toBeLessThanOrEqual(8 * 400);
    const [dates] = await rows<{ first: string; last: string; days: number }>(
      `select min(bill_date)::text as first, max(bill_date)::text as last,
              count(distinct bill_date)::int as days from bills`,
    );
    expect(dates).toEqual({ first: '2026-03-11', last: '2026-04-19', days: 40 });
  });

  it('keeps the ledger true: balances never below zero, item_stock equals the ledger', async () => {
    await seedVolume(db, { ...SMALL, now: NOW });

    const [negative] = await rows<{ n: number }>(
      'select count(*)::int as n from stock_movements where balance_after < 0',
    );
    expect(negative!.n).toBe(0);
    const mismatched = await rows(
      `select s.item_id from item_stock s
       join (select item_id, sum(quantity) as total from stock_movements group by item_id) m
         on m.item_id = s.item_id
       where s.quantity <> m.total`,
    );
    expect(mismatched).toEqual([]);
    // Each item's last movement's balance is its stock
    const lastWrong = await rows(
      `select s.item_id from item_stock s
       join lateral (select balance_after from stock_movements m where m.item_id = s.item_id
                     order by created_at desc, id desc limit 1) last on true
       where last.balance_after <> s.quantity`,
    );
    expect(lastWrong).toEqual([]);
    // A sale per line, a sale_cancel per line of a cancelled bill
    const [counts] = await rows<{
      lines: number;
      sales: number;
      cancels: number;
      cancelledLines: number;
    }>(
      `select (select count(*)::int from bill_lines) as lines,
              (select count(*)::int from stock_movements where type = 'sale') as sales,
              (select count(*)::int from stock_movements where type = 'sale_cancel') as cancels,
              (select count(*)::int from bill_lines l join bills b on b.id = l.bill_id
                 where b.status = 'cancelled') as "cancelledLines"`,
    );
    expect(counts!.sales).toBe(counts!.lines);
    expect(counts!.cancels).toBe(counts!.cancelledLines);
  });

  it('numbers bills gaplessly per financial year, with the right FY and bill_sequences', async () => {
    await seedVolume(db, { ...SMALL, now: NOW });

    const years = await rows<{ fy: string; n: number; max: number; seqs: number }>(
      `select fy, count(*)::int as n, max(seq) as max, count(distinct seq)::int as seqs
       from bills group by fy order by fy`,
    );
    expect(years.map((y) => y.fy)).toEqual(['25-26', '26-27']);
    for (const year of years) {
      expect([year.max, year.seqs]).toEqual([year.n, year.n]);
    }
    const sequences = await rows<{ fy: string; last_seq: number }>(
      'select fy, last_seq from bill_sequences order by fy',
    );
    expect(sequences).toEqual(years.map((y) => ({ fy: y.fy, last_seq: y.n })));

    const sample = await rows<{ bill_date: string; fy: string; bill_no: string; seq: number }>(
      `select bill_date::text, fy, bill_no, seq from bills order by id limit 50`,
    );
    for (const bill of sample) {
      expect(bill.fy).toBe(financialYear(new Date(`${bill.bill_date}T12:00:00+05:30`)));
      expect(bill.bill_no).toBe(`VOL/${bill.fy}/${String(bill.seq).padStart(6, '0')}`);
    }
  });

  it('computes every bill from its lines as computeBill does, and payments add up to the total', async () => {
    await seedVolume(db, { ...SMALL, now: NOW });

    const bills = await rows<{
      subtotal: string;
      discount: string;
      round_off: string;
      total: string;
      sub: string;
      disc: string;
      net: string;
      paid: string;
    }>(
      `select b.subtotal_paise as subtotal, b.discount_paise as discount,
              b.round_off_paise as round_off, b.total_paise as total,
              l.sub, l.disc, l.net, p.paid
       from bills b
       join (select bill_id, sum(quantity * unit_price_paise) as sub, sum(discount_paise) as disc,
                    sum(line_total_paise) as net from bill_lines group by bill_id) l on l.bill_id = b.id
       join (select bill_id, sum(amount_paise) as paid from bill_payments group by bill_id) p
         on p.bill_id = b.id`,
    );
    expect(bills).toHaveLength(400);
    for (const bill of bills) {
      expect(Number(bill.subtotal)).toBe(Number(bill.sub));
      expect(Number(bill.discount)).toBe(Number(bill.disc));
      expect(Number(bill.total)).toBe(roundToRupee(Number(bill.net)));
      expect(Number(bill.total)).toBe(Number(bill.net) + Number(bill.round_off));
      expect(Number(bill.paid)).toBe(Number(bill.total));
    }
    const wrongLines = await rows(
      `select l.id from bill_lines l join items i on i.id = l.item_id
       where l.item_name <> i.name or l.item_code <> i.code or l.mrp_paise <> i.mrp_paise
          or l.unit_price_paise <> i.selling_price_paise
          or l.line_total_paise <> l.quantity * l.unit_price_paise - l.discount_paise`,
    );
    expect(wrongLines).toEqual([]);
  });

  it('cancels about 1% of bills with a reason, and gives the logins the fixed password', async () => {
    const result = await seedVolume(db, { ...SMALL, bills: 2_000, now: NOW });

    const [cancelled] = await rows<{ n: number; incomplete: number }>(
      `select count(*)::int as n,
              count(*) filter (where cancelled_by is null or cancelled_at is null
                                 or cancel_reason is null)::int as incomplete
       from bills where status = 'cancelled'`,
    );
    expect(cancelled!.n).toBeGreaterThan(0);
    expect(cancelled!.n).toBeLessThan(60);
    expect(cancelled!.incomplete).toBe(0);

    const users = await rows<{ username: string; role: string; password_hash: string }>(
      'select username, role, password_hash from users order by username',
    );
    expect(users.map((u) => [u.username, u.role])).toEqual([
      ['vadmin', 'admin'],
      ['vcash1', 'cashier'],
      ['vcash2', 'cashier'],
      ['vcash3', 'cashier'],
    ]);
    expect(await verifyPassword(VOLUME_PASSWORD, users[0]!.password_hash)).toBe(true);
    const mapped = await rows('select 1 from user_branches where branch_id = $1', [
      result.branchId,
    ]);
    expect(mapped).toHaveLength(3);
  });

  it('refuses in production and on a database that has data, changing nothing', async () => {
    await expect(seedVolume(db, { ...SMALL, nodeEnv: 'production' })).rejects.toMatchObject({
      code: 'SEED_REFUSED',
    });
    await createUser(pool);
    await expect(seedVolume(db, SMALL)).rejects.toMatchObject({ code: 'NOT_EMPTY' });
    const [left] = await rows<{ n: number }>(
      'select (select count(*)::int from branches) + (select count(*)::int from items) as n',
    );
    expect(left!.n).toBe(0);
  });
});
