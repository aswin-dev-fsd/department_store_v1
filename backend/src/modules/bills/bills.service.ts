// Bills (cashiers, per branch; D-13 to D-18): the counter's money and stock transaction. The
// browser sends ids, quantities, discounts, payments and an optional customer; every price and
// total is worked out here with the shared bill math, so the screen's preview and the stored bill
// agree. Every bill is audited (D-30).
import { createHash } from 'node:crypto';
import type { Db, DbOrTx } from '@ds/database';
import {
  businessDate,
  computeBill,
  financialYear,
  formatBillNo,
  type Bill,
  type BillSummary,
  type CancelBillInput,
  type ComputedBill,
  type CreateBillInput,
  type ListBillsQuery,
  type Page,
  type Receipt,
} from '@ds/shared';
import { logAudit } from '../../lib/audit.js';
import { isUniqueViolationOf } from '../../lib/db-errors.js';
import { AppError, NotFoundError, ValidationError } from '../../lib/errors.js';
import type { RequestContext } from '../../middleware/auth.js';
import { findOrCreateByPhone } from '../customers/customers.service.js';
import { postMovements } from '../stock/stock.service.js';
import { allocateBillSeq } from './bill-number.service.js';
import * as model from './bills.model.js';
import type {
  BillDetailRow,
  BillLineRow,
  BillPaymentRow,
  BillSummaryRow,
  SellableItem,
} from './bills.model.js';

function toBill(row: BillDetailRow, lines: BillLineRow[], payments: BillPaymentRow[]): Bill {
  return {
    id: row.id,
    billNo: row.billNo,
    fy: row.fy,
    seq: row.seq,
    billDate: row.billDate,
    status: row.status,
    cashier: { id: row.cashierId, fullName: row.cashierName },
    customer:
      row.customerId === null
        ? null
        : { id: row.customerId, phone: row.customerPhone ?? '', name: row.customerName },
    subtotalPaise: row.subtotalPaise,
    discountPaise: row.discountPaise,
    roundOffPaise: row.roundOffPaise,
    totalPaise: row.totalPaise,
    lines: lines.map((line) => ({
      lineNo: line.lineNo,
      itemId: line.itemId,
      itemName: line.itemName,
      itemCode: line.itemCode,
      mrpPaise: line.mrpPaise,
      unitPricePaise: line.unitPricePaise,
      quantity: line.quantity,
      discountPaise: line.discountPaise,
      lineTotalPaise: line.lineTotalPaise,
    })),
    payments: payments.map((payment) => ({ mode: payment.mode, amountPaise: payment.amountPaise })),
    cancelledBy:
      row.cancelledBy === null
        ? null
        : { id: row.cancelledBy, fullName: row.cancelledByName ?? '' },
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelReason: row.cancelReason,
    createdAt: row.createdAt.toISOString(),
  };
}

/** A bill of the branch with its lines and payments; another branch's is not found. */
export async function loadBill(db: DbOrTx, branchId: number, id: number): Promise<Bill> {
  const row = await model.findBill(db, branchId, id);
  if (!row) {
    throw new NotFoundError('Bill not found');
  }
  return toBill(row, await model.findLines(db, id), await model.findPayments(db, id));
}

/**
 * Every line's item, active and of this branch, with its current price. An item that is
 * inactive, of another branch or unknown answers 404, as the ledger does.
 */
async function requireItems(
  db: DbOrTx,
  branchId: number,
  input: CreateBillInput,
): Promise<Map<number, SellableItem>> {
  const ids = [...new Set(input.lines.map((line) => line.itemId))];
  const found = new Map(
    (await model.findSellableItems(db, branchId, ids)).map((item) => [item.id, item]),
  );
  if (ids.some((id) => !found.has(id))) {
    throw new NotFoundError('Item not found, or no longer sold');
  }
  return found;
}

/** The bill's amounts from the items' current prices; a discount above its line is a 422. */
function priceBill(input: CreateBillInput, items: Map<number, SellableItem>): ComputedBill {
  const lines = input.lines.map((line) => ({
    unitPricePaise: items.get(line.itemId)!.sellingPricePaise,
    quantity: line.quantity,
    discountPaise: line.discountPaise,
  }));
  const problems = lines.flatMap((line, index) =>
    line.discountPaise > line.quantity * line.unitPricePaise
      ? [
          {
            path: `body.lines.${index}.discountPaise`,
            message: 'The discount cannot be more than the line amount',
          },
        ]
      : [],
  );
  if (problems.length > 0) {
    throw new ValidationError('Invalid request data', problems);
  }
  try {
    return computeBill(lines, { roundOff: input.roundOff });
  } catch (error) {
    if (error instanceof RangeError) {
      throw new ValidationError('Invalid request data', [
        { path: 'body.lines', message: 'This bill is too large' },
      ]);
    }
    throw error;
  }
}

/** The constraint that lets only one save of a draft commit (D-35). */
const IDEMPOTENCY_KEY_CONSTRAINT = 'bills_idempotency_key_key';

/**
 * A fingerprint of what the counter sent, leaving out the key (D-35): the same draft sent again
 * gives the same hash, and any change to a line, a payment, the customer or the rounding does not.
 * Taken from the parsed input, so spacing in a phone or name does not count as a change.
 */
export function requestHashOf(input: CreateBillInput): string {
  const canonical = JSON.stringify({
    lines: input.lines.map((line) => [line.itemId, line.quantity, line.discountPaise]),
    payments: input.payments.map((payment) => [payment.mode, payment.amountPaise]),
    customer: input.customer ? [input.customer.phone, input.customer.name ?? null] : null,
    roundOff: input.roundOff,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

/**
 * The bill already saved under this key, when this is a retry of the same draft by the same
 * cashier at the same branch; undefined when the key is new. Anything else under a used key is
 * refused with 409 IDEMPOTENCY_KEY_REUSED and saves nothing: a changed draft learns the number
 * of the bill that was saved, another branch learns nothing about it.
 */
async function replayOf(
  db: Db,
  ctx: RequestContext,
  branchId: number,
  key: string,
  hash: string,
): Promise<Bill | undefined> {
  const saved = await model.findBillByIdempotencyKey(db, key);
  if (!saved) return undefined;
  if (saved.branchId !== branchId) {
    throw new AppError(
      'IDEMPOTENCY_KEY_REUSED',
      'This idempotency key was already used for another bill',
      undefined,
      409,
    );
  }
  if (saved.cashierId !== ctx.user.id || saved.requestHash !== hash) {
    throw new AppError(
      'IDEMPOTENCY_KEY_REUSED',
      `Bill ${saved.billNo} was already saved with this key; this bill was not saved`,
      { billNo: saved.billNo },
      409,
    );
  }
  return loadBill(db, branchId, saved.id);
}

/**
 * Save a bill, safe to retry (D-35): with an idempotency key already used for this same draft,
 * the bill saved then is answered (`created: false`) and nothing is written: no number, no stock
 * movement, no audit row. Two saves of one draft at once both run the transaction below; the
 * unique key lets one commit, the other rolls back whole (its number included, so the numbers
 * stay gapless) and answers the bill that committed.
 */
export async function saveBill(
  db: Db,
  ctx: RequestContext,
  branchId: number,
  input: CreateBillInput,
  at: Date,
  ip: string | null,
): Promise<{ bill: Bill; created: boolean }> {
  const key = input.idempotencyKey?.toLowerCase();
  if (key === undefined) {
    return { bill: await writeBill(db, ctx, branchId, input, at, ip, null), created: true };
  }
  const keyed = { key, hash: requestHashOf(input) };
  const earlier = await replayOf(db, ctx, branchId, keyed.key, keyed.hash);
  if (earlier) return { bill: earlier, created: false };
  try {
    return { bill: await writeBill(db, ctx, branchId, input, at, ip, keyed), created: true };
  } catch (error) {
    if (isUniqueViolationOf(error, IDEMPOTENCY_KEY_CONSTRAINT)) {
      const winner = await replayOf(db, ctx, branchId, keyed.key, keyed.hash);
      if (winner) return { bill: winner, created: false };
    }
    throw error;
  }
}

/** Save a bill and answer it, a retry answering the bill already saved (see `saveBill`). */
export async function createBill(
  db: Db,
  ctx: RequestContext,
  branchId: number,
  input: CreateBillInput,
  at: Date,
  ip: string | null,
): Promise<Bill> {
  return (await saveBill(db, ctx, branchId, input, at, ip)).bill;
}

/**
 * Save a complete bill in one transaction (overview §7.3; Task 5.5): load the items and their
 * prices, compute the totals, check the payments add up to the total exactly, find or create the
 * customer, take the next bill number, insert the bill, its lines and payments, then take the
 * stock out through the ledger. Any failure, a short item included (INSUFFICIENT_STOCK, from the
 * ledger), rolls all of it back, the bill number too, so the numbers stay gapless.
 *
 * `at` is the moment of the sale; it decides the financial year and the IST business date.
 * `keyed` is the draft's idempotency key and request hash, stored on the bill (D-35).
 *
 * The bill number's row stays locked from its allocation until the commit, so bills of one branch
 * queue there; the saved bill is read back after the commit, to keep that wait short.
 */
async function writeBill(
  db: Db,
  ctx: RequestContext,
  branchId: number,
  input: CreateBillInput,
  at: Date,
  ip: string | null,
  keyed: { key: string; hash: string } | null,
): Promise<Bill> {
  const billId = await db.transaction(async (tx) => {
    const items = await requireItems(tx, branchId, input);
    const amounts = priceBill(input, items);

    const paidPaise = input.payments.reduce((sum, payment) => sum + payment.amountPaise, 0);
    if (paidPaise !== amounts.totalPaise) {
      throw new AppError('PAYMENT_MISMATCH', 'The payments do not add up to the bill total', {
        totalPaise: amounts.totalPaise,
        paidPaise,
      });
    }

    const customer = input.customer
      ? await findOrCreateByPhone(tx, input.customer.phone, input.customer.name, {
          actorId: ctx.user.id,
          branchId,
          ip,
        })
      : null;

    const branchCode = await model.findBranchCode(tx, branchId);
    if (branchCode === undefined) {
      throw new NotFoundError('Branch not found');
    }
    const fy = financialYear(at);
    const seq = await allocateBillSeq(tx, branchId, fy);

    const bill = await model.insertBill(tx, {
      branchId,
      fy,
      seq,
      billNo: formatBillNo(branchCode, fy, seq),
      billDate: businessDate(at),
      cashierId: ctx.user.id,
      customerId: customer?.id ?? null,
      subtotalPaise: amounts.subtotalPaise,
      discountPaise: amounts.discountPaise,
      roundOffPaise: amounts.roundOffPaise,
      totalPaise: amounts.totalPaise,
      idempotencyKey: keyed?.key ?? null,
      requestHash: keyed?.hash ?? null,
      createdAt: at,
    });
    await model.insertLines(
      tx,
      input.lines.map((line, index) => {
        const item = items.get(line.itemId)!;
        const computed = amounts.lines[index]!;
        return {
          billId: bill.id,
          lineNo: index + 1,
          itemId: item.id,
          itemName: item.name,
          itemCode: item.code,
          mrpPaise: item.mrpPaise,
          unitPricePaise: computed.unitPricePaise,
          quantity: computed.quantity,
          discountPaise: computed.discountPaise,
          lineTotalPaise: computed.lineTotalPaise,
        };
      }),
    );
    await model.insertPayments(
      tx,
      input.payments.map((payment) => ({ billId: bill.id, ...payment })),
    );

    // Last, so the movements can name the bill; a short item throws and undoes everything above
    await postMovements(tx, {
      branchId,
      userId: ctx.user.id,
      movements: input.lines.map((line) => ({
        itemId: line.itemId,
        quantity: -line.quantity,
        type: 'sale',
        refType: 'bill',
        refId: bill.id,
      })),
    });

    await logAudit(tx, {
      actorId: ctx.user.id,
      branchId,
      action: 'bill.create',
      entity: 'bill',
      entityId: bill.id,
      after: {
        billNo: bill.billNo,
        totalPaise: bill.totalPaise,
        lineCount: input.lines.length,
        payments: input.payments,
        customerId: bill.customerId,
        ...(keyed && { idempotencyKey: keyed.key }),
      },
      ip,
    });
    return bill.id;
  });
  return loadBill(db, branchId, billId);
}

function toSummary(row: BillSummaryRow): BillSummary {
  return {
    id: row.id,
    billNo: row.billNo,
    billDate: row.billDate,
    status: row.status,
    cashier: { id: row.cashierId, fullName: row.cashierName },
    customer:
      row.customerPhone === null ? null : { phone: row.customerPhone, name: row.customerName },
    totalPaise: row.totalPaise,
    createdAt: row.createdAt.toISOString(),
  };
}

/** A moment as IST wall-clock text for the receipt, like '30-10-2026 14:05' (fixed UTC+05:30). */
export function istDateTime(at: Date): string {
  const ist = new Date(at.getTime() + (5 * 60 + 30) * 60 * 1000).toISOString();
  return `${ist.slice(8, 10)}-${ist.slice(5, 7)}-${ist.slice(0, 4)} ${ist.slice(11, 16)}`;
}

/** One page of the branch's bills, newest first, filtered as asked. */
export async function listBills(
  db: Db,
  branchId: number,
  query: ListBillsQuery,
): Promise<Page<BillSummary>> {
  const { rows, total } = await model.listBills(db, branchId, query);
  return { items: rows.map(toSummary), total, limit: query.limit, offset: query.offset };
}

/** A bill of the branch with its lines and payments; another branch's is not found. */
export async function getBill(db: Db, branchId: number, id: number): Promise<Bill> {
  return loadBill(db, branchId, id);
}

/**
 * Everything the 80mm receipt prints (Task 5.9): the business and branch details, the bill with
 * its lines, totals and payments, the cashier, and the time in IST. A cancelled bill's receipt
 * says so. Another branch's bill is not found.
 */
export async function getReceipt(db: Db, branchId: number, id: number): Promise<Receipt> {
  const bill = await loadBill(db, branchId, id);
  const { settings, branch } = await model.findReceiptHeader(db, branchId);
  if (!settings || !branch) {
    throw new NotFoundError('The business has not been set up yet', 'NOT_SET_UP');
  }
  return {
    business: {
      name: settings.businessName,
      address: settings.address,
      phone: settings.phone,
      gstin: settings.gstin,
    },
    branch: {
      code: branch.code,
      name: branch.name,
      address: branch.address,
      phone: branch.phone,
      footer: branch.billFooter,
    },
    billNo: bill.billNo,
    billDate: bill.billDate,
    issuedAtIst: istDateTime(new Date(bill.createdAt)),
    cashierName: bill.cashier.fullName,
    customer: bill.customer && { phone: bill.customer.phone, name: bill.customer.name },
    lines: bill.lines,
    subtotalPaise: bill.subtotalPaise,
    discountPaise: bill.discountPaise,
    roundOffPaise: bill.roundOffPaise,
    totalPaise: bill.totalPaise,
    payments: bill.payments,
    status: bill.status,
    cancelReason: bill.cancelReason,
  };
}

/**
 * Cancel a bill with a reason, in one transaction (D-14; overview §7.4): lock it and check it is
 * still completed (a cancelled bill answers DOCUMENT_LOCKED), put every line's quantity back
 * through the ledger (`sale_cancel`), mark it cancelled and audit it. The bill keeps its number;
 * the money is refunded outside the system. Another branch's bill is not found.
 */
export async function cancelBill(
  db: Db,
  ctx: RequestContext,
  branchId: number,
  id: number,
  input: CancelBillInput,
  ip: string | null,
): Promise<Bill> {
  return db.transaction(async (tx) => {
    const current = await model.findBillForUpdate(tx, branchId, id);
    if (!current) {
      throw new NotFoundError('Bill not found');
    }
    if (current.status !== 'completed') {
      throw new AppError('DOCUMENT_LOCKED', 'This bill is already cancelled');
    }
    const lines = await model.findLines(tx, id);
    await postMovements(tx, {
      branchId,
      userId: ctx.user.id,
      movements: lines.map((line) => ({
        itemId: line.itemId,
        quantity: line.quantity,
        type: 'sale_cancel',
        refType: 'bill',
        refId: id,
      })),
    });
    await model.markCancelled(tx, id, ctx.user.id, input.reason);
    await logAudit(tx, {
      actorId: ctx.user.id,
      branchId,
      action: 'bill.cancel',
      entity: 'bill',
      entityId: id,
      before: { status: 'completed' },
      after: { status: 'cancelled', reason: input.reason, billNo: current.billNo },
      ip,
    });
    return loadBill(tx, branchId, id);
  });
}
