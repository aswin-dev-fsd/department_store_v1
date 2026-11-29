# Performance check

Task 7.3, measured 2026-11-29. Every target is met. Three indexes were added (migration `0004_bill_read_indexes`) for reads that scanned every bill line.

## How it was measured

- **Data:** `npm run db:seed-volume -w @ds/backend -- --url-from TEST_DATABASE_URL` filled the local test database in 41 s (one transaction). It holds one branch with:
  - 20,000 items, each with a barcode and opening stock
  - 5,000 customers
  - 100,000 bills from 2025-11-29 to 2026-11-28: about 274 a day between 09:00 and 21:00 IST, 30% with a customer, 1% cancelled
  - 450,000 bill lines
  - 474,238 stock movements
  - payments: 60% cash, 30% UPI, 10% split

  The seed keeps the ledger and numbering rules (see `backend/src/scripts/seed-volume.ts`). Statistics were refreshed (`ANALYZE`) before timing.
- **Machine:** the dev PC (Windows 11), local PostgreSQL 18.6, Node 24. API and database run on the same machine, so there is **no network time** between them.
- **Timing:** each action was sent through the real Express app (session check, permission, validation, the service, the JSON reply) with Supertest, as a cashier or the Admin with a real session. There were 5 warm-up calls, then 20–200 timed calls with varied inputs (random barcodes, eight search terms, random bills). Times are wall-clock per request.

## Results against the targets

Times are in milliseconds: the median, with the 95th percentile in brackets. "Before" is without the indexes; "after" is with them.

| Action | Target | Before | After | Met |
|---|---|---|---|---|
| Item lookup by barcode | < 100 ms | 4.9 (6.2) | 4.6 (6.2) | yes |
| Name search (a page of 20) | < 300 ms | 50.6 (95.9) | 45.8 (66.1) | yes |
| Bill save (10 lines) | < 300 ms | 94.9 (216.7) | 14.8 (18.2) | yes |
| Day summary (Admin, the branch's day) | < 1 s | 10.8 (12.8) | 5.5 (7.4) | yes |
| Item-wise sales for 1 month (a page of 50) | < 2 s | 85.2 (141.2) | 87.2 (118.8) | yes |

Other actions measured, without targets:

| Action | Before | After |
|---|---|---|
| Day summary, cashier's own day | 10.7 (13.8) | 5.1 (6.4) |
| Day summary, every branch | 10.5 (12.0) | 5.2 (5.8) |
| Bill detail (lines and payments) | 69.7 (187.8) | 6.2 (8.7) |
| Receipt data (fetched after every save) | 79.2 (186.5) | 6.7 (7.8) |
| Bills list, first page | 89.0 (203.7) | 13.0 (15.3) |
| Bills list, by customer phone | 5.5 (7.9) | 5.5 (6.8) |
| Bills list, by part of a bill number | 100.8 (136.7) | 104.3 (133.0) |
| Stock report (a page of 50) | 12.1 (13.4) | 12.1 (14.4) |
| Low-stock report | 15.4 (19.7) | 16.8 (22.8) |
| An item's movement history (a page of 20) | 6.7 (8.5) | 6.9 (8.1) |

## What was slow, and the fix

`EXPLAIN ANALYZE` showed three plans that read a whole table:

| Query | Plan before | Fix |
|---|---|---|
| A bill's lines (bill detail, receipt, cancel, and the saved bill's reply) | Parallel seq scan of all 450,000 `bill_lines`: 70 ms for 6 rows | `bill_lines_bill_id_idx` on `bill_lines (bill_id)` |
| A bill's payments (detail, receipt, day summary) | Seq scan of all `bill_payments` | `bill_payments_bill_id_idx` on `bill_payments (bill_id)` |
| Bills list, newest first | Seq scan of the branch's bills, then a top-N sort | `bills_branch_created_idx` on `bills (branch_id, created_at, id)` |

These scans grow with every bill sold, so they would have kept getting slower. The first two indexes were proposed at Task 5.1 and not built then. The migration only adds indexes; on the test database it took 0.5 s.

## Not fixed, and why

- **Searching by part of a bill number** (~100 ms) reads every bill of the branch, because `ILIKE '%…%'` can't use a btree index. It is acceptable at one year of data. If it becomes slow: a trigram index (`pg_trgm`), or search by the number's start only.
- **Item-wise sales** joins a month of bills to their lines, then groups about 16,600 items (85 ms). It is far under its target and needs no change.

## What these numbers don't cover

- **Network time.** In production the API and the database may sit on different machines. Then every query also pays the round trip between them; a bill save runs several queries in one transaction. The plan says to measure in the production region (Mumbai); that waits for the hosting decision (PD-03) and the go-live rehearsal (Task 7.6). Neon Singapore (staging) is slower again for an Indian server.
- **Several counters at once.** Each action was timed alone. Concurrent bill saves are proven correct by the concurrency tests, but not timed.
- **The browser.** Screen rendering and the receipt print are not included.

## To run it again

1. Empty a throwaway database. Today that is the local test database, which the test suite empties anyway.
2. Run `npm run db:seed-volume -w @ds/backend -- --url-from TEST_DATABASE_URL`. It migrates first, refuses production and any database that already has data, and prints the counts and the throwaway logins.
3. Time the actions. The script used for this file was kept outside the repo; see Task 7.3's note in `progress.md`.
