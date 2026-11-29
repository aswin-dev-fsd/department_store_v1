// Volume seed for the performance check (Task 7.3): a year of trading in one branch, so the
// counter's queries can be timed on a realistic amount of data. Throwaway databases only.
//
// The data is written with set-based SQL (generate_series), not through the services: a year of
// bills one transaction at a time would take hours. It still keeps every rule the services keep:
// the stock ledger's running balances never go below zero and item_stock equals the ledger;
// bill numbers are gapless per financial year and bill_sequences holds the last one; every bill's
// amounts are the sum of its lines, rounded to the rupee as computeBill does; payments add up to
// the total; lines snapshot the item's name, code and prices.
import { businessDate } from '@ds/shared';
import type { Db, Tx } from '@ds/database';
import { sql } from 'drizzle-orm';
import { AppError } from '../lib/errors.js';
import { hashPassword } from '../modules/auth/auth.service.js';

/** Fixed logins of the volume data (throwaway databases only, like the dev seed: D-32). */
export const VOLUME_PASSWORD = 'Volume#2026';
export const VOLUME_BRANCH_CODE = 'VOL';

export interface VolumeOptions {
  /** The process's NODE_ENV: the seed never runs in production. */
  nodeEnv: string;
  items?: number;
  bills?: number;
  customers?: number;
  /** Bills are spread evenly over this many days, ending yesterday (IST). */
  days?: number;
  /** "Today", for tests; the last seeded day is the day before. */
  now?: Date;
}

export interface VolumeResult {
  branchId: number;
  adminId: number;
  cashierIds: number[];
  items: number;
  bills: number;
  billLines: number;
  movements: number;
  customers: number;
  firstDate: string;
  lastDate: string;
}

const CASHIERS = ['vcash1', 'vcash2', 'vcash3'];

async function hasData(db: Db): Promise<boolean> {
  const { rows } = await db.execute<{ n: number }>(
    sql`select (select count(*)::int from users)
             + (select count(*)::int from client_settings)
             + (select count(*)::int from branches) as n`,
  );
  return Number(rows[0]?.n) > 0;
}

async function count(tx: Tx, table: string, branchId: number): Promise<number> {
  const query =
    table === 'bill_lines'
      ? sql`select count(*)::int as n from bill_lines l join bills b on b.id = l.bill_id
            where b.branch_id = ${branchId}`
      : sql`select count(*)::int as n from ${sql.identifier(table)} where branch_id = ${branchId}`;
  const { rows } = await tx.execute<{ n: number }>(query);
  return Number(rows[0]!.n);
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Fill an empty database with a year of trading in one branch (VOL): the client settings, an
 * Admin and three cashiers (password VOLUME_PASSWORD), 20 categories, `items` items with barcodes
 * and opening stock, `customers` customers, and `bills` bills over `days` days ending yesterday,
 * 1% of them cancelled, with their lines, payments and stock movements. One transaction.
 *
 * Refuses in production, and refuses a database that already has users, settings or branches.
 */
export async function seedVolume(db: Db, options: VolumeOptions): Promise<VolumeResult> {
  const {
    nodeEnv,
    items = 20_000,
    bills = 100_000,
    customers = 5_000,
    days = 365,
    now = new Date(),
  } = options;
  if (nodeEnv === 'production') {
    throw new AppError(
      'SEED_REFUSED',
      'The volume seed never runs in production (NODE_ENV=production). Nothing was changed.',
    );
  }
  if (await hasData(db)) {
    throw new AppError(
      'NOT_EMPTY',
      'This database already has data. The volume seed needs an empty, throwaway database. Nothing was changed.',
    );
  }
  const lastDate = addDays(businessDate(now), -1);
  const firstDate = addDays(lastDate, -(days - 1));
  const passwordHash = await hashPassword(VOLUME_PASSWORD); // before the transaction: bcrypt is slow

  return db.transaction(async (tx) => {
    // Repeatable data: random() follows this seed within the transaction's session
    await tx.execute(sql`select setseed(0.42)`);

    await tx.execute(sql`insert into client_settings (id, business_name, address, phone)
      values (1, 'Volume Test Stores', 'Test Road', '0421 000000')`);
    const branch = await tx.execute<{ id: string }>(sql`insert into branches (code, name, address)
      values (${VOLUME_BRANCH_CODE}, 'Volume test branch', 'Test Road') returning id`);
    const branchId = Number(branch.rows[0]!.id);

    const admin = await tx.execute<{ id: string }>(sql`insert into users
      (username, password_hash, full_name, role) values ('vadmin', ${passwordHash}, 'Volume Admin', 'admin')
      returning id`);
    const adminId = Number(admin.rows[0]!.id);
    const cashierIds: number[] = [];
    for (const [i, username] of CASHIERS.entries()) {
      const row = await tx.execute<{ id: string }>(sql`insert into users
        (username, password_hash, full_name, role)
        values (${username}, ${passwordHash}, ${`Volume Cashier ${i + 1}`}, 'cashier') returning id`);
      const id = Number(row.rows[0]!.id);
      cashierIds.push(id);
      await tx.execute(
        sql`insert into user_branches (user_id, branch_id) values (${id}, ${branchId})`,
      );
    }
    const cashierArray = sql`array[${sql.join(
      cashierIds.map((id) => sql`${id}::bigint`),
      sql`, `,
    )}]`;

    await tx.execute(sql`insert into categories (branch_id, name)
      select ${branchId}, 'Category ' || lpad(c::text, 2, '0') from generate_series(1, 20) c`);

    // Names mix a product, a brand and a size, so a name search finds a realistic share of items
    await tx.execute(sql`
      insert into items (branch_id, code, barcode, name, category_id, mrp_paise, selling_price_paise,
                         reorder_level)
      select ${branchId},
             'V' || lpad(i::text, 5, '0'),
             '890' || lpad(i::text, 10, '0'),
             (array['Rice','Sugar','Tea','Coffee','Soap','Shampoo','Biscuits','Oil','Dal','Salt',
                    'Atta','Ghee','Jam','Noodles','Detergent','Toothpaste','Chips','Juice','Milk',
                    'Butter','Paneer','Curd','Spice Mix','Pickle','Sauce','Honey','Oats','Cornflakes',
                    'Vermicelli','Semolina','Jaggery','Cashew','Almond','Raisin','Candle','Matchbox',
                    'Incense','Bulb','Battery','Notebook'])[1 + i % 40]
               || ' ' ||
             (array['Gold','Fresh','Royal','Daily','Prime','Classic','Super','Pure','Green','Star',
                    'Lotus','Sun','Moon','River','Hill','Field','Home','Value','Choice','Select',
                    'Supreme','Regal','Crown','Diamond','Silver'])[1 + (i / 40) % 25]
               || ' ' || (1 + (i / 1000) % 20) * 50 || ' g',
             (select id from categories where branch_id = ${branchId}
               order by id offset (i % 20) limit 1),
             1000 + (i * 37) % 50000,
             1000 + (i * 37) % 50000 - (i % 5) * 100,
             case when i % 3 = 0 then 10 end
      from generate_series(1, ${items}::int) i`);

    await tx.execute(sql`insert into customers (phone, name)
      select (9000000000 + c)::text, 'Customer ' || c from generate_series(1, ${customers}::int) c`);

    // Bills: evenly over the days, 09:00–21:00 IST, numbered per financial year in time order
    await tx.execute(sql`
      with raw as (
        select k,
               ${firstDate}::date + (k % ${days}::int) as d,
               (random() * 43199)::int as secs,
               (${cashierArray})[1 + floor(random() * ${cashierIds.length})::int] as cashier_id,
               case when random() < 0.3
                    then (select min(id) from customers) + floor(random() * ${customers})::bigint
               end as customer_id,
               random() < 0.01 as cancelled
        from generate_series(1, ${bills}::int) k
      ), timed as (
        select *,
               ((d + time '09:00') + make_interval(secs => secs)) at time zone 'Asia/Kolkata' as at,
               case when extract(month from d) >= 4
                    then to_char(d, 'YY') || '-' || to_char(d + interval '1 year', 'YY')
                    else to_char(d - interval '1 year', 'YY') || '-' || to_char(d, 'YY')
               end as fy
        from raw
      ), numbered as (
        select *, row_number() over (partition by fy order by at, k) as seq from timed
      )
      insert into bills (branch_id, fy, seq, bill_no, bill_date, cashier_id, customer_id,
                         subtotal_paise, discount_paise, round_off_paise, total_paise, status,
                         cancelled_by, cancelled_at, cancel_reason, created_at)
      select ${branchId}, fy, seq, ${VOLUME_BRANCH_CODE} || '/' || fy || '/' || lpad(seq::text, 6, '0'),
             d, cashier_id, customer_id, 0, 0, 0, 0,
             (case when cancelled then 'cancelled' else 'completed' end)::bill_status,
             case when cancelled then cashier_id end,
             case when cancelled then at + interval '10 minutes' end,
             case when cancelled then 'Volume test cancel' end,
             at
      from numbered`);

    // 1–8 lines a bill (4.5 on average), 1–3 packs each, a 1-rupee discount on one line in ten.
    // The lateral subquery refers to the outer row so random() is drawn per line, not once.
    await tx.execute(sql`
      insert into bill_lines (bill_id, line_no, item_id, item_name, item_code, mrp_paise,
                              unit_price_paise, quantity, discount_paise, line_total_paise)
      select b.id, n, i.id, i.name, i.code, i.mrp_paise, i.selling_price_paise, r.q,
             r.disc, r.q * i.selling_price_paise - r.disc
      from bills b
      cross join lateral generate_series(1, 1 + ((b.id * 2654435761) % 8)::int) n
      cross join lateral (
        select (select min(id) from items where branch_id = ${branchId})
                 + floor(random() * ${items} + 0 * n)::bigint as item_id,
               1 + floor(random() * 3 + 0 * n)::int as q,
               case when random() + 0 * n < 0.1 then 100 else 0 end as disc
      ) r
      join items i on i.id = r.item_id
      where b.branch_id = ${branchId}`);

    // Amounts from the lines; the net rounded to the nearest rupee, exactly 50 paise up
    await tx.execute(sql`
      update bills b
      set subtotal_paise = s.sub, discount_paise = s.disc, round_off_paise = s.ro,
          total_paise = s.net + s.ro
      from (
        select bill_id, sum(quantity * unit_price_paise) as sub, sum(discount_paise) as disc,
               sum(line_total_paise) as net,
               case when sum(line_total_paise) % 100 >= 50 then 100 - sum(line_total_paise) % 100
                    else -(sum(line_total_paise) % 100) end as ro
        from bill_lines group by bill_id
      ) s
      where b.id = s.bill_id and b.branch_id = ${branchId}`);

    // 60% cash, 30% UPI, 10% split between cash and card
    await tx.execute(sql`
      with x as materialized (
        select id, total_paise as total, random() as r from bills where branch_id = ${branchId}
      )
      insert into bill_payments (bill_id, mode, amount_paise)
      select id, (case when r < 0.6 then 'cash' when r < 0.9 then 'upi' else 'cash' end)::payment_mode,
             case when r >= 0.9 then total - total / 2 else total end
      from x
      union all
      select id, 'card'::payment_mode, total / 2 from x where r >= 0.9`);

    // The ledger: an opening movement per item (everything it will sell, plus 1–200 left over),
    // then a sale per line and a sale_cancel per line of a cancelled bill, each with its running
    // balance in time order
    await tx.execute(sql`
      with opening as (
        select i.id as item_id,
               coalesce(s.sold, 0) + 1 + floor(random() * 200)::int as qty
        from items i
        left join (select item_id, sum(quantity)::int as sold from bill_lines group by item_id) s
          on s.item_id = i.id
        where i.branch_id = ${branchId}
      ), events as (
        select item_id, 'opening'::movement_type as type, qty, 'import'::movement_ref_type as ref_type,
               null::bigint as ref_id, ${adminId}::bigint as created_by,
               (${firstDate}::date - 1 + time '08:00') at time zone 'Asia/Kolkata' as at,
               0 as ord, 0::bigint as line_id
        from opening
        union all
        select l.item_id, 'sale', -l.quantity, 'bill', b.id, b.cashier_id, b.created_at, 1, l.id
        from bill_lines l join bills b on b.id = l.bill_id
        where b.branch_id = ${branchId}
        union all
        select l.item_id, 'sale_cancel', l.quantity, 'bill', b.id, b.cancelled_by, b.cancelled_at,
               2, l.id
        from bill_lines l join bills b on b.id = l.bill_id
        where b.branch_id = ${branchId} and b.status = 'cancelled'
      )
      insert into stock_movements (branch_id, item_id, type, quantity, balance_after, ref_type,
                                   ref_id, created_by, created_at)
      select ${branchId}, item_id, type, qty,
             sum(qty) over (partition by item_id order by at, ord, line_id
                            rows between unbounded preceding and current row),
             ref_type, ref_id, created_by, at
      from events
      order by at, ord, line_id`);

    await tx.execute(sql`
      insert into item_stock (item_id, quantity)
      select item_id, sum(quantity) from stock_movements where branch_id = ${branchId}
      group by item_id`);

    await tx.execute(sql`
      insert into bill_sequences (branch_id, fy, last_seq)
      select branch_id, fy, max(seq) from bills where branch_id = ${branchId} group by branch_id, fy`);

    // Fresh statistics, so the planner sees the real sizes when the timings are taken
    for (const table of ['items', 'bills', 'bill_lines', 'bill_payments', 'stock_movements']) {
      await tx.execute(sql`analyze ${sql.identifier(table)}`);
    }

    return {
      branchId,
      adminId,
      cashierIds,
      items: await count(tx, 'items', branchId),
      bills: await count(tx, 'bills', branchId),
      billLines: await count(tx, 'bill_lines', branchId),
      movements: await count(tx, 'stock_movements', branchId),
      customers,
      firstDate,
      lastDate,
    };
  });
}
