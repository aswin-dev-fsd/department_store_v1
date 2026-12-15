# Architecture

How the system is built and deployed **as it exists today**. For business rules and the plan, see [project-overview.md](project-overview.md); for decisions, [pending-decisions.md](pending-decisions.md).

Last updated: 2026-12-15 · State: Phases 0–6 built, and Phase 7 Tasks 7.1–7.3 (login rate limit, security review, performance check). Tasks 7.4–7.6 (backups, deploy kit, go-live rehearsal) wait for the hosting decision (PD-03), made at go-live.

## Contents

1. [At a glance](#1-at-a-glance)
2. [Environments](#2-environments)
3. [Staging deployment topology](#3-staging-deployment-topology)
4. [Repository and packages](#4-repository-and-packages)
5. [Backend](#5-backend)
6. [Database layer](#6-database-layer)
7. [Frontend](#7-frontend)
8. [Shared contract](#8-shared-contract)
9. [Security](#9-security)
10. [Testing architecture](#10-testing-architecture)
11. [Build and deploy pipeline](#11-build-and-deploy-pipeline)
12. [Free-tier limits and operations](#12-free-tier-limits-and-operations)
13. [Versions](#13-versions)
14. [Known gaps](#14-known-gaps)
15. [Keeping this document current](#15-keeping-this-document-current)

---

## 1. At a glance

```
                 ┌───────────────── one repo (npm workspaces) ─────────────────┐
                 │  shared/  ── types, money helpers, API envelope             │
                 │  database/── Drizzle client, migrations, db:check           │
                 │  backend/ ── Express API  (uses shared + database)          │
                 │  frontend/── React app    (uses shared)                     │
                 └──────────────────────────────────────────────────────────────┘
                         │ git push main (GitHub: aswin-dev-fsd/department_store_v1)
           ┌─────────────┴──────────────┐
           ▼                            ▼
   Vercel builds frontend/      Render builds backend/ (+ runs migrations)
           │                            │
Browser ──►│ Vercel edge ── /api/* ────►│ Render, Singapore ───► Neon Postgres 18, Singapore
           │ (static app)   rewrite     │ (Node 24, Express)        (dept-store-staging)
```

- **One TypeScript codebase**, four packages, one lockfile.
- **One origin for the browser:** the web app and `/api` share an address, so session cookies are first-party everywhere — locally through Vite's proxy, on staging through Vercel's rewrite.
- **Separate PostgreSQL databases** for dev, test and staging, so none can damage another: dev and test on a local PostgreSQL 18 (D-33), staging on Neon. The Neon dev and test projects are kept for online test runs.

---

## 2. Environments

| Environment | Runs where | Web app | API | Database (Neon project) | Purpose |
|---|---|---|---|---|---|
| **Development** | Your PC | http://localhost:5173 (Vite) | http://localhost:4000 (tsx watch) | local `dept_store_dev` (D-33); Neon `dept-store-dev` kept | Writing code |
| **Tests** | Your PC | — | in-process (Supertest) | local `dept_store_test` — wiped by tests; Neon `dept-store-test` for online runs on request | Automated checks (`npm run verify`) |
| **Staging** | Vercel + Render | https://dept-store-staging.vercel.app | https://dept-store-api-staging.onrender.com | `dept-store-staging` | Dev-only online copy: catch hosting problems early, demo, rehearse releases (D-31) |
| **Production** | *Planned — AWS leaning (PD-03)* | — | — | its own | The client's live store |

All three Neon projects: AWS **Singapore** (`aws-ap-southeast-1`), **PostgreSQL 18.6**, direct (non-pooled) connections. The local server is **PostgreSQL 18.6** too (Windows service `postgresql-x64-18`, port 5432), so the versions match.

---

## 3. Staging deployment topology

### 3.1 Request flow

```
1. Browser ──HTTPS──► Vercel edge (nearest PoP; observed bom1 = Mumbai)
2.   static files (/, /assets/*) ........ served by Vercel directly
3.   /api/*  ── rewrite (frontend/vercel.json) ──HTTPS──► dept-store-api-staging.onrender.com
4.                Render proxy ──► Node process (Express, PORT=10000 given by Render)
5.                   Express ──TLS 1.3, verified cert, channel binding──► Neon (Singapore)
6. Response travels back the same way; the browser only ever sees dept-store-staging.vercel.app
```

| Rule in `frontend/vercel.json` | Effect |
|---|---|
| `/api/:path*` → `https://dept-store-api-staging.onrender.com/api/:path*` | API calls proxied to Render; same origin for the browser |
| `/(.*)` → `/index.html` | Client-side routes (e.g. `/bills/42`) load the app instead of 404. Real files are served first; rewrites only apply when no file matches |

### 3.2 Why this shape

| Choice | Reason |
|---|---|
| Vercel rewrite instead of calling Render directly | A browser call to `onrender.com` from `vercel.app` would make the session cookie *third-party*, which browsers block. Through the rewrite it is first-party (SameSite `lax`) and no CORS preflight is needed |
| Render and Neon in the **same region** (Singapore) | Each bill makes several database round trips; keeping them inside one region makes them ~1 ms instead of ~60 ms each. Only the browser ↔ Singapore hop crosses the sea, once per request |
| Separate staging database | Local experiments and test runs never break the online copy; Render's migrations never touch the database you're developing on |
| `TRUST_PROXY=4` | Four proxy hops sit between a Vercel visitor and Express (Render's local proxy, Render's internal proxy, Cloudflare, Vercel); `req.ip` must come from `X-Forwarded-For` for rate limiting and audit IPs. It was first set to 2, which recorded Cloudflare's address; see §3.4 |

### 3.3 Service settings

| Service | Setting | Value |
|---|---|---|
| **Vercel** project `dept-store-staging` | Root Directory | `frontend` |
| | Install Command | `cd .. && npm ci --include=dev` |
| | Build Command | `cd .. && npm run build:packages && npm run build -w @ds/frontend` |
| | Output Directory | `dist` |
| | Node.js | 24.x |
| | Plan | Hobby — non-commercial; acceptable for this dev-only copy (D-31) |
| **Render** web service `dept-store-api-staging` | Region / plan | Singapore / Free |
| | Root Directory | *(blank — repo root, needed for workspaces)* |
| | Build Command | `npm ci --include=dev && npm run build:packages && npm run build -w @ds/backend && npm run db:migrate` |
| | Start Command | `node backend/dist/server.js` |
| | Health check path | `/api/v1/health/live` (no database call — see §12) |
| | Auto-deploy | On commit to `main` |
| | Env vars | `NODE_ENV=production`, `NODE_VERSION=24`, `DATABASE_URL` *(secret)*, `CORS_ORIGIN=https://dept-store-staging.vercel.app`, `COOKIE_SECURE=true`, `SESSION_TTL_HOURS=12`, `LOG_LEVEL=info`, `TRUST_PROXY=4` *(verified, §3.4)* |
| **Neon** project `dept-store-staging` | Region / version | AWS Singapore / Postgres 18 |
| | Connection | direct (pooling off); string stored only in Render |

`--include=dev` matters: Render applies `NODE_ENV=production` during the build too, and plain `npm ci` would then skip TypeScript and the other build tools.

### 3.4 How the server finds the visitor's IP

Express counts addresses from the app outward and `TRUST_PROXY` says how many to trust; `req.ip` is the first one it doesn't. Render's logs of two probe requests (2026-10-10) show what each proxy adds to `X-Forwarded-For`:

| Position from the app | Via Vercel | Direct to Render |
|---|---|---|
| socket | `::1` (a proxy on Render's own machine) | `::1` |
| 1 | `10.31.197.151` (Render internal) | `10.31.197.151` |
| 2 | `172.70.143.249` (Cloudflare) | `172.68.147.162` (Cloudflare) |
| 3 | `13.233.78.144` (Vercel, AWS Mumbai) | **the visitor** |
| 4 | **the visitor** | |

Running those exact headers through Express's own `proxy-addr`:

| `TRUST_PROXY` | Via Vercel records | Direct to Render records |
|---|---|---|
| 2 (the first setting) | Cloudflare ✗ | Cloudflare ✗ |
| 3 | Vercel's address ✗ | the visitor ✓ |
| **4** | **the visitor ✓** | the visitor ✓ |

The first setting, 2, matches what the staging audit rows showed (all Cloudflare). Staging therefore needs **4**, because real traffic comes through Vercel. The value must be measured again for every environment; the check is in `dev-setup.md` §11.

**Verified on 2026-10-10** with four failed logins after the change to 4 (the `ip` column of their audit rows):

| Test | Recorded |
|---|---|
| via Vercel, normal | the visitor ✓ |
| via Vercel, with a made-up `X-Forwarded-For: 203.0.113.9` | **the visitor** ✓ (Vercel overwrote the made-up header) |
| direct to Render, normal | the visitor ✓ |
| direct to Render, with the made-up header | `203.0.113.9` (spoofed) |

Caveats: a hop count trusts whatever sits that far left, so anyone calling the Render address *directly* can choose the IP recorded, as the last row shows (accepted on dev-only staging; §14). Through Vercel it cannot be spoofed. Vercel also adds an `x-vercel-proxy-signature` header whose purpose I found no documentation for: it is treated as a secret and redacted from logs.

---

## 4. Repository and packages

```
department_store_v1/
├── AGENTS.md              rules for developers and AI agents
├── package.json           workspaces + root scripts (verify, dev:*, build, db:*)
├── tsconfig.base.json     strict TypeScript settings shared by every package
├── eslint.config.js       one lint config (React hooks rules only for frontend/)
├── .env.example           every env var with placeholders (.env is git-ignored)
├── .gitattributes         LF line endings everywhere
├── .claude/launch.json    dev servers for Claude Code's Browser pane
├── docs/                  plans, decisions, this document
├── shared/                @ds/shared
├── database/              @ds/database
├── backend/               @ds/backend
└── frontend/              @ds/frontend   (+ vercel.json)
```

| Package | Purpose | Output | Used by |
|---|---|---|---|
| `@ds/shared` | API contract: money helpers (paise), response-envelope types, health types, the zod schemas of every API area, the permission map, the ledger's movement vocabularies | `shared/dist` (tsc, incremental) | backend, frontend |
| `@ds/database` | Drizzle client (`createDb`), TLS/connection settings, migration runner, `db:check` / `db:migrate` / `db:generate` CLIs, the schema (access, catalog, ledger, purchase, customer and billing tables) | `database/dist` (tsc, incremental) | backend |
| `@ds/backend` | Express API | `backend/dist` (tsc) | deployed to Render |
| `@ds/frontend` | React single-page app | `frontend/dist` (Vite) | deployed to Vercel |

**How packages connect:** `backend` and `frontend` import `@ds/shared` / `@ds/database` through npm workspace links, resolving to each package's built `dist/` via its `exports`. No TypeScript project references are needed. `npm run build:packages` compiles them, and every dev/test/check command runs it first.

**Incremental package builds** (`incremental` + `dist/.tsbuildinfo`): a rebuild with nothing changed writes no files. Without this, starting the frontend dev server rewrote `database/dist`, which made the backend's watcher restart mid-request (found in Task 1.9).

---

## 5. Backend

### 5.1 Process and composition

| File | Role |
|---|---|
| `src/server.ts` | Entry point: creates the app, `listen(PORT)`, graceful shutdown on SIGTERM/SIGINT (stop accepting, finish in-flight requests, close the DB pool; force-exit after 10 s) |
| `src/app.ts` | `createApp(deps, { trustProxy, logger })` builds the Express app without listening, so tests drive it with Supertest; `logger` (default: the app logger) lets a test read the request log lines |
| `src/deps.ts` | `AppDeps` — what routes need from outside (today: `db`). Passed in, so tests supply a real test DB or a fake |
| `src/db.ts` | The process-wide pool: `createDb(env.DATABASE_URL)` (max 10 connections) |
| `src/routes.ts` | `API_MOUNTS`, the list of every module's router and its path, mounted in order under `/api/v1`. `security.test.ts` walks the same list to check every route (§9) |
| `src/lib/` | Shared helpers: `response` (envelope), `errors` (typed errors), `logger` (pino, secrets redacted), `audit` (`logAudit` + redaction), `changes` (`changedFields`: what really changed, for before/after audit rows), `db-errors` (`isUniqueViolation`, looks through Drizzle's wrapper), `like` (`likePattern`: a search pattern with the LIKE wildcards `%` and `_` escaped), `temporary-password`, `branch-scope` |
| `src/modules/<feature>/` | One folder per feature: `routes` → `controller` (req/res only) → `service` (logic) → `model` (database queries only) + tests. Today: `auth`, `bills`, `branches`, `categories`, `customers`, `health`, `import`, `items`, `purchases`, `reports`, `settings`, `stock` (with adjustments), `users`, `vendors` |
| `src/middleware/` | `auth` (`requireAuth`), `permissions` (`requirePermission`, `requireBranch`), `validate`, `rateLimit` (the login limits, Task 7.1), `notFound`, `errorHandler` |
| `src/scripts/` | Operator command-line tasks. `<name>.ts` holds the logic (exported and tested), `<name>.cli.ts` is the thin executable, run with `npm run <name>`; `cli.ts` holds what they share (`out`, `fail`, `CliUsageError`). Today: `setup-client`, `reset-password`, the dev-only `seed-dev` (`npm run db:seed`) and the throwaway-only `seed-volume` (`npm run db:seed-volume`), both below |

**`setup:client`** creates a new client's `client_settings` row and its first Admin, in one transaction. The Admin gets a 16-character temporary password (letters and digits without look-alikes, from `crypto.randomInt`) which the script prints once to the terminal; the database holds only its bcrypt hash and `must_change_password` is set. Two audit rows are written (`client_settings.create`, `user.create`, no actor). It refuses, changing nothing, if any user or settings exist, even when two runs start together (an atomic insert decides the winner). It writes to `DATABASE_URL`, so for staging a variable set in the operator's terminal overrides `.env`; commands are in `docs/dev-setup.md`.

**`db:seed`** (Task 3.8) fills an **empty** development database with demo data by calling the real services: `setupClient` (settings and the Admin), `createBranch` (`TPR`, `CBE`), `createUser` and `setUserBranches` (`cashier1` in Tiruppur, `cashier2` in both branches), `changePassword` and the CSV import for each branch (5 categories and 50 items each, EAN-13 barcodes, prices, opening stock through the ledger). Each account's generated temporary password is replaced straight away through `changePassword` by a fixed public dev password, written in `seed-dev.ts` and `docs/dev-setup.md`: it is hashed like any other, each change writes an `auth.password_change` audit row, and no change is forced at login. These passwords exist only in this dev seed; the Users screen, `setup:client` and `reset-password` still make random temporary ones. The seed refuses in production, answers "already seeded" when both branches exist, and refuses a database that holds any other data. It is several transactions, not one: after a half-way stop, empty the database and run it again. Since 2026-10-30 it also adds three demo vendors per branch.

**`db:seed-volume`** (Task 7.3) fills an **empty, throwaway** database with a year of trading in one branch (`VOL`): 20,000 items, 5,000 customers, 100,000 bills (1% cancelled) with about 450,000 lines, their payments and stock movements. It uses set-based SQL (`generate_series`) in one transaction, not the services, so it takes under a minute. It still keeps their rules: ledger balances never below zero and `item_stock` equal to the ledger, gapless bill numbers per financial year, amounts rounded as `computeBill` does. `--url-from DATABASE_URL|TEST_DATABASE_URL` names the target (no URL is typed). It migrates the target first, and refuses production and any database with users, settings or branches. Results: `docs/performance.md`.

### 5.2 Middleware order (every request)

| # | Middleware | Why here |
|---|---|---|
| 0 | `app.set('trust proxy', TRUST_PROXY)` | `req.ip` is the real client behind Vercel + Render |
| 1 | `pino-http` | First, so even rejected requests are logged; one compact line per request (§5.6); health paths skipped (polled constantly) |
| 2 | `helmet()` | Security headers (HSTS, nosniff, CSP, frame options…); hides `X-Powered-By` |
| 3 | `cors({ origin: CORS_ORIGIN[], credentials: true })` | Explicit allow-list; other origins get no CORS headers |
| 4 | `cookieParser()` | Reads the `ds_session` cookie for `requireAuth` |
| 5 | `express.json({ limit: '1mb' })` | Body parsing with a size cap; only `application/json` bodies are parsed |
| 6 | `/api/v1` routes | Feature modules. Per route, as needed: `requireAuth(db)` → `requirePermission('…')` → `requireBranch` → `validate({ params, query, body })` → controller |
| 7 | `notFound` | Unknown routes → 404 envelope |
| 8 | `errorHandler` | Every error → failure envelope (below) |

`POST /auth/login` alone runs two rate limiters before `validate` (Task 7.1, `middleware/rateLimit.ts`). They count only refused logins (401): 10 per IP + username in 15 minutes, and 30 per username from any IP in an hour (both proposed). Over a limit the answer is 429 `TOO_MANY_ATTEMPTS` with `Retry-After`, given before the password is checked. The username is matched trimmed and in any case, and IPv6 addresses are grouped by /56. The counts live in memory per process, which is enough because each client runs one API process; no `RateLimit-*` headers are sent.

The CSV import is the one route that reads a `text/csv` body: `express.text` (5 MB cap) runs inside that route, after login and the permission check, so a file is read only for someone allowed to send it. The route is mounted ahead of the branches routes on the same prefix, so it answers its own path with its own permission (`admin:import`) instead of inheriting `admin:branches`.

**Route guards** (`backend/src/middleware/`, Task 2.4):

| Guard | Does | Fails with |
|---|---|---|
| `requireAuth(db)` | Reads `ds_session`, verifies it (`auth.service.verifySession`), sets `req.ctx = { user, activeBranchId, sessionId, sessionToken }` | 401 `UNAUTHORIZED` / `SESSION_EXPIRED` / `ACCOUNT_DISABLED` |
| `requirePermission(p)` | `can(user.role, p)` from the shared permission map. Without `requireAuth` in front it answers 401 — never "allowed". Each handler it makes is recorded (`permissionCheckedBy`), so the security test can find it on every route | 403 `FORBIDDEN` |
| `requireBranch` / `activeBranchId(req)` | The session's active branch, used to filter every branch-owned query. It reads as empty the moment the cashier is unmapped from the branch or the branch is deactivated (checked in the same query as the session) | 403 `NO_ACTIVE_BRANCH` |
| `validate({ params, query, body })` | zod-parses each part and replaces it with the parsed value (coerced numbers, defaults, unknown fields dropped) | 422 `VALIDATION_ERROR`, details `[{ path: 'body.quantity', message }]` |

### 5.3 Error handling

| Thrown | HTTP | `error.code` | Body |
|---|---|---|---|
| `AppError` (business rule) | 400 | specific, e.g. `INSUFFICIENT_STOCK` | message + `details` |
| `ValidationError` / `ZodError` | 422 | `VALIDATION_ERROR` | `details: [{ path, message }]` |
| `AuthError` | 401 | `UNAUTHORIZED` (or specific) | message |
| too many failed logins | 429 | `TOO_MANY_ATTEMPTS` | message + `details.retryAfterSeconds`; `Retry-After` header |
| `ForbiddenError` | 403 | `FORBIDDEN` (or specific) | message |
| `NotFoundError` / unknown route | 404 | `NOT_FOUND` | message |
| malformed JSON body | 400 | `INVALID_JSON` | message |
| body over the route's cap (1 MB; 5 MB for the CSV import) | 413 | `PAYLOAD_TOO_LARGE` | message |
| import body that is not `text/csv` | 415 | `CSV_REQUIRED` | message |
| import file with problems | 422 | `IMPORT_INVALID` | `details: [{ row, column, message }]`, every problem; nothing saved |
| anything else | 500 | `INTERNAL_ERROR` | generic message only — full error logged server-side, never sent |

Every response uses the envelope: `{ success, data | error, meta: { timestamp, version } }`.

### 5.4 Endpoints today

| Method & path | Touches DB | Used by | Returns |
|---|---|---|---|
| `GET /api/v1/health` | yes (`select 1`, 5 s timeout) | status page, humans | `{ status, uptimeSeconds, database: 'ok'│'down' }` — always 200; a timeout is logged |
| `GET /api/v1/health/live` | **no** | Render health check, keep-awake pings | `{ status, uptimeSeconds }` |
| `POST /api/v1/auth/login` | yes | login screen | `MeResponse` + sets the `ds_session` cookie (httpOnly, SameSite=lax, Path=/, Secure in production, expires with the session) |
| `GET /api/v1/auth/me` | yes | app start, route guards | `MeResponse`: user, permissions, branches, active branch, `needsBranchSelection` |
| `POST /api/v1/auth/select-branch` | yes | branch picker | `MeResponse` |
| `POST /api/v1/auth/change-password` | yes | forced or voluntary change | `MeResponse`; ends the user's other sessions |
| `POST /api/v1/auth/logout` | yes | logout | clears the cookie, deletes the session |
| `GET /api/v1/admin/branches` | yes | Admin → Branches | `Page<Branch>` ordered by code, active and inactive alike; `?limit=20&offset=0&isActive=true\|false` |
| `POST /api/v1/admin/branches` | yes | Admin → Branches | `Branch` (201). Code 1–3 letters, typed in any case, stored upper-case; a code already in use answers 400 `DUPLICATE_CODE` |
| `PATCH /api/v1/admin/branches/:id` | yes | Admin → Branches | `Branch`. Any fields, or `isActive` to deactivate / reactivate |
| `GET /api/v1/admin/settings` | yes | Admin → Settings | `ClientSettings` (business name, address, phone); 404 `NOT_SET_UP` before `setup:client` has run |
| `PUT /api/v1/admin/settings` | yes | Admin → Settings | `ClientSettings`. Replaces the record: an omitted address or phone is cleared |
| `GET /api/v1/admin/users` | yes | Admin → Users | `Page<UserSummary>` ordered by username (ignoring case), each with its branches; `?limit=20&offset=0&role=&isActive=` |
| `POST /api/v1/admin/users` | yes | Admin → Users | `{ user, temporaryPassword }` (201), the password shown this once. A taken username (any case) answers 400 `DUPLICATE_USERNAME` |
| `PATCH /api/v1/admin/users/:id` | yes | Admin → Users | `UserSummary`. A new `fullName`, or `isActive` to deactivate / reactivate |
| `POST /api/v1/admin/users/:id/reset-password` | yes | Admin → Users | `{ temporaryPassword }`, shown once; ends the user's sessions; they must change it at next login |
| `PUT /api/v1/admin/users/:id/branches` | yes | Admin → Users | `UserSummary`. Replaces the cashier's whole list of branches |
| `POST /api/v1/admin/branches/:id/import` | yes | Admin → Import | `{ categoriesCreated, itemsCreated, openingMovements }` (201). The CSV file is the request body (`Content-Type: text/csv`, up to 5 MB); `admin:import` |
| `GET /api/v1/categories` | yes | Catalog → Categories, drop-downs | `Page<Category>` by name (ignoring case); `stock:read`, active branch |
| `POST /api/v1/categories`, `PATCH /api/v1/categories/:id` | yes | Catalog → Categories | `Category` (201 / 200); `category:write`. A name the branch already uses (any case) answers 400 `DUPLICATE_NAME` |
| `GET /api/v1/items` | yes | Catalog → Items | `Page<Item>` by name, with stock; `?search=&categoryId=&active=&limit&offset` (`active` left out: both); `stock:read` |
| `GET /api/v1/items/lookup` | yes | the counter (Phase 5) | one active `Item` by exact `?barcode=` or `?code=`, else 404; `bill:create` |
| `POST /api/v1/items`, `PATCH /api/v1/items/:id` | yes | Catalog → Items | `Item`; `item:write`. Create inserts the item **and** its stock row (0) in one transaction; `isActive` deactivates or reactivates; 400 `DUPLICATE_CODE` / `DUPLICATE_BARCODE`; a selling price above the MRP is a 422 |
| `GET /api/v1/vendors`, `POST /api/v1/vendors`, `PATCH /api/v1/vendors/:id` | yes | Catalog → Vendors | `Page<Vendor>` (`?search=&active=`) / `Vendor`; all need `vendor:write`. The optional GSTIN must match the 15-character pattern |
| `GET /api/v1/stock` | yes | Stock | `Page<StockLine>` (every item of the branch with its quantity, by name; `?categoryId=`); `stock:read`. A cashier reads their branch; the Admin names it with `?branchId=` |
| `GET /api/v1/stock/:itemId/movements` | yes | Stock → history | `Page<StockMovement>`, newest first, with type, quantity, balance after, reason, note, who and when; same branch rule |
| `POST /api/v1/stock/adjustments` | yes | Stock → Adjust | `{ itemId, quantity (± packs, not 0), reason, note }` → 201 with the stock before and after; `stock:adjust`, active branch. One `adjustment` movement and a `stock.adjust` audit row; below zero is 400 `INSUFFICIENT_STOCK` |
| `GET /api/v1/purchases`, `GET /api/v1/purchases/:id` | yes | Purchases | `Page<PurchaseSummary>` newest invoice date first (`?status=&vendorId=&from=&to=`) / one purchase with its lines; `purchase:write`, active branch |
| `POST /api/v1/purchases`, `PUT /api/v1/purchases/:id` | yes | Purchases → editor | A draft (201 / 200); `purchase:write`. The server computes every total; an edit replaces the header and all lines; a posted or cancelled purchase is 400 `DOCUMENT_LOCKED`; the same vendor invoice again is 400 `DUPLICATE_INVOICE` |
| `POST /api/v1/purchases/:id/post` | yes | Purchases → Post | `purchase:post`. One transaction: stock in through the ledger, new prices applied (each changed item audited), locked; an empty draft is 400 `EMPTY_PURCHASE` |
| `POST /api/v1/purchases/:id/cancel` | yes | Purchases → Cancel | `{ reason }`, `purchase:cancel`. Stock out through the ledger; stock already sold is 400 `INSUFFICIENT_STOCK`. Prices stay as they are |
| `GET /api/v1/customers/lookup` | yes | Billing → customer | the customer with `?phone=` (any common format, normalised to 10 digits), or 404; `bill:create`; client-wide, so no branch is needed |
| `POST /api/v1/bills` | yes | Billing | `{ lines: [{ itemId, quantity, discountPaise }], payments: [{ mode, amountPaise }], customer?, roundOff, idempotencyKey? }` → the saved bill (201); `bill:create`, active branch. One transaction: prices from the items, `computeBill`, payments must equal the total (400 `PAYMENT_MISMATCH`), customer found or created, bill number from `bill_sequences`, lines snapshot the item, then the `sale` movements (a short item rolls back everything, the number too). **Safe to retry (D-35):** the same `idempotencyKey` with the same contents, cashier and branch answers the bill already saved (200, nothing written, not audited); two at once: the unique key lets one commit, the other rolls back whole and answers it; a used key with different contents, cashier or branch is 409 `IDEMPOTENCY_KEY_REUSED` (`details.billNo` for the same branch only) |
| `GET /api/v1/bills`, `GET /api/v1/bills/:id` | yes | Bills | `Page<BillSummary>` newest first (`?from=&to=&billNo=&phone=&cashierId=&status=`) / one bill with lines and payments; `bill:read` |
| `GET /api/v1/bills/:id/receipt` | yes | Billing (after every save), Bills → Reprint | everything the receipt prints: business and branch, bill number, IST date and time, cashier, customer, lines, totals, payments, status; `bill:read`. 404 `NOT_SET_UP` before `setup:client` |
| `POST /api/v1/bills/:id/cancel` | yes | Bills → Cancel | `{ reason }`, `bill:cancel`. `sale_cancel` movements give the stock back; the number is kept. A branch with any bill answers `CODE_LOCKED` to a new branch code |
| `GET /api/v1/reports/day-summary`, `/stock`, `/low-stock` | yes | Reports (cashier) | The cashier's own bills that day (`report:own-day-summary`), the branch's stock and low stock (`stock:read`). Strict queries: naming a cashier or branch is 422 |
| `GET /api/v1/admin/reports/:report` | yes | Reports → All (Admin) | `day-summary`, `item-sales`, `stock`, `low-stock`, `purchase-register` for one branch or (no `branchId`) all; `report:all`. A range is at most 366 days; an unknown branch is 404 |

**Login flow details:** an unknown username is still checked against a dummy bcrypt hash, so response time doesn't reveal which usernames exist. Every failure answers `INVALID_CREDENTIALS` and is audited with the attempted username, never the password. Until a temporary password is changed, every route except me / change-password / logout answers 403 `PASSWORD_CHANGE_REQUIRED`. Every login event writes an audit row in the same transaction (D-30). A successful login also deletes every expired session (Task 7.2), so they don't pile up; an expired session is refused whenever it is used.

**Admin routes** (`/admin/*`) need the matching `admin:*` permission; a cashier gets 403. Their conventions apply to every later list and update route:
- **Lists** take `?limit=20&offset=0` (limit 1–100; digits only, so `1e3` or `0x10` are refused) and answer a `Page`: `{ items, total, limit, offset }`.
- **Updates** lock the row, change only the fields that really differ, and write one audit row with just those before/after values. A request that changes nothing writes nothing. Status changes get their own action (`branch.deactivate`, `branch.activate`); other edits are `branch.update`, `client_settings.update`.
- **Duplicates** never surface as a 500: creates use `INSERT … ON CONFLICT DO NOTHING`, and edits translate the database's unique violation into `DUPLICATE_CODE`. Two simultaneous creates of one code give exactly one 201 and one 400.
- **Deactivating a branch** takes effect on the very next request of any cashier working in it (Task 2.4's session check), so it needs no sign-out.
- The settings API leaves the GSTIN out until GST is decided (PD-01). Once a branch has a bill (cancelled ones count) its code is locked: a new code answers 400 `CODE_LOCKED` (Task 5.6).

**User management rules** (`users.service.ts`):
- The server makes the temporary password (16 characters) and returns it once, on create and on reset. It is stored only as a bcrypt hash and appears in no audit row or list. The user must change it at first login.
- **Role and username are fixed** once an account exists in v1: to change either, create a new account.
- **You cannot deactivate your own account**, which also guarantees at least one active Admin always remains; nor reset your own password here (use "Change password").
- **Deactivating or resetting ends all the user's sessions in the same transaction.** Deleting them at once matters beyond the next request: otherwise reactivating a user would bring their old sessions back to life (the session check alone would accept them again). Both cases are tested.
- **Branch mapping** (`PUT /:id/branches`) replaces the whole list, for cashiers only. A branch can be *added* only if it exists and is active; one already mapped may stay after being deactivated, so a list can be saved again unchanged. A cashier working in a removed branch loses it on their next request. Audit rows record ids and codes before and after.
- **`reset-password` command** (`npm run reset-password -- --username <name>`) shares its core (`resetUserPassword`) with the API route. It is for when nobody can use the Admin screens, e.g. the only Admin lost the password before first login; it prints the new temporary password once, writes an audit row with no actor, and works for a deactivated account too (with a note).

**Catalog, stock and import rules** (Phase 3):
- **Branch scoping:** categories, items and vendors are read and written through the session's active branch; a record of another branch is a 404, never a leak. The Admin works in no branch, so gets 403 on all of them. Stock reads are the exception: someone holding `report:all` (the Admin) names the branch with `?branchId=` (missing: 422; unknown: 404), while a cashier naming any branch but their own gets 403.
- **Audit:** every create and edit writes one audit row in the same transaction, with before/after for the fields that really changed (`category.create` / `category.update`, `item.create` / `item.update` / `item.activate` / `item.deactivate`, `vendor.*` likewise, `branch.import` with the counts). Names and prices are plain data in these rows; nothing secret is involved.
- **Duplicates** are typed errors, never a 500: categories use an atomic `INSERT … ON CONFLICT DO NOTHING`; items and vendors catch the unique violation and then look at which of code or barcode is taken. Two cashiers adding the same code at once give one 201 and one 400.
- **Money** is whole paise end to end. The shared schemas refuse a selling price above the MRP when both are sent, and the item service compares a single new price with the stored other one.
- **Search** is `ILIKE` with the wildcards escaped (`lib/like`), over the name, code and barcode of items and the name of vendors; lookups by barcode or code are exact.
- **Stock reads** order the movements by row id, newest first: the id is the order the stock lock applied them in, which is the order `balance_after` follows (the clock time is not).
- **CSV import** checks the whole file before it saves anything: header, every row against the shared row schema, the price rule, repeats inside the file, and codes and barcodes the branch already has; every problem is answered at once as `[{ row, column, message }]` (row 1 is the header). A good file is saved in one transaction: missing categories (matched by name in any letter case), items and stock rows in batches of 500 per statement, then one `opening` movement per item with stock through `postMovements`. Two imports at once cannot both win: the loser gets 422 (duplicates) or 400 `IMPORT_CONFLICT`, never a 500.

### 5.5 Configuration

All settings come from `backend/src/config/env.ts` (the only file that reads `process.env`), validated once at startup by `env.schema.ts`. Locally they load from the repo-root `.env`; on Render from its dashboard.

| Variable | Default | Production rule |
|---|---|---|
| `NODE_ENV` | `development` | `production` |
| `PORT` | `4000` | given by Render (10000) |
| `DATABASE_URL` | **required** | postgres URL |
| `TEST_DATABASE_URL` | optional | not set |
| `CORS_ORIGIN` | `http://localhost:5173` | **required**, comma list, never `*` |
| `SESSION_TTL_HOURS` | `12` | — |
| `COOKIE_SECURE` | `false` | **must be `true`** |
| `LOG_LEVEL` | `info` | — |
| `TRUST_PROXY` | `0` | `4` on staging (§3.4); measure it for every new environment |

An invalid setting stops the server at startup with a list of variable names — never their values.

### 5.6 Logging

pino writes one JSON line per event. Each request gets **one compact line** (Task 7.2): `req: { id, method, url }` (the path only: a query string can carry a customer's phone), `res: { statusCode }`, `responseTime`, and `userId` / `branchId` once `requireAuth` has run. Headers and bodies are never logged; secrets (`password`, `token`, cookies, `Authorization`, `Set-Cookie`, `x-vercel-proxy-signature`) are redacted besides. `request-log.test.ts` reads the lines of a real login and checks this. Levels: 5xx → error, 4xx → warn, else info. Business history goes to the audit log (D-30), not to these logs.

### 5.7 The stock ledger service

`stock.service.postMovements(tx, { branchId, userId, movements })` is the **only** code that changes `item_stock` (Task 3.2). Its callers: the import (opening stock), purchase posting and cancelling, bill saving and cancelling, and stock adjustments. It never opens a transaction: the caller passes its own, so a stock change commits or rolls back with the document behind it.

- It locks the stock rows of the items involved with one statement, `SELECT … ORDER BY item_id FOR UPDATE OF item_stock`, joined to `items` so that an item of another branch (or none) is simply not returned and answers 404. One ordered statement means two callers needing overlapping items queue in the same order and cannot deadlock.
- It walks the movements in order, tracking each item's running balance and its lowest point, and throws `INSUFFICIENT_STOCK` (listing every short item) **before writing anything**. Then it writes all the quantities in one `UPDATE … FROM (VALUES …)` and all the ledger rows in one `INSERT`. Each row records `balance_after`, so the history reads as a running total.
- The invariant, checked by the tests after every scenario: an item's stock equals the sum of its ledger rows, and each row's `balance_after` equals the running total up to it. The concurrency tests (two counters selling the last unit; opposite orders of the same two items) were run ten times in a row when the service was built.
- Reads (`GET /stock`, the history) live in the same module but never write.

---

## 6. Database layer

| Aspect | How it works |
|---|---|
| Driver / ORM | `pg` connection pool wrapped by Drizzle ORM (`NodePgDatabase`, typed `Db`) |
| Connection security | `connectionConfig()` upgrades `sslmode=require/prefer/verify-ca` to **`verify-full`** (full certificate + hostname check; pg 9 would weaken `require`) and switches on **channel binding** when the URL asks for it (pg ignores it in the URL). Verified live: **TLS 1.3, certificate verified** on all Neon projects |
| Pool sizes | app 10 · tests 20 (concurrency tests) · migrator / `db:check` 1 · 15 s connect timeout (Neon wake-up) |
| Migrations | Schema in `database/src/schema/` → `npm run db:generate -- --name=<what>` writes SQL to `database/migrations/` (read before commit) → `runMigrations(url)` applies pending ones and returns how many were new (0 = up to date; `null` = none generated). `db:migrate` prints "Applied N new migration(s)" or "already up to date". Staging runs it during Render's build |
| Tables (Phase 2) | `client_settings` (single row, `id = 1`), `branches` (code `^[A-Z]{1,3}$`, unique), `users` (username unique ignoring case; role `admin`/`cashier`), `user_branches` (composite key; a branch with mapped users can't be deleted), `sessions` (unique `token_hash`; removed with their user), `audit_logs` (`jsonb` before/after; indexed by entity, time, actor). Migration `0000_access_and_audit` |
| Tables (Phase 3) | `categories` (name unique per branch, ignoring case), `items` (code unique per branch; barcode unique per branch when present; prices as `bigint` paise; `hsn_code` and `gst_rate numeric(5,2)` stay empty until PD-01), `item_stock` (primary key `item_id`; `CHECK (quantity >= 0)`), `vendors`, `stock_movements` (append-only ledger: signed `quantity` with `CHECK (quantity <> 0)`, `balance_after`, enums `movement_type`, `movement_ref_type`, `adjustment_reason`; `batch_no` and `expiry_date` stay empty until PD-02; indexed by `(item_id, created_at)`). Quantities are `integer`. Every foreign key is `RESTRICT`: nothing is ever deleted, only deactivated. Not enforced in SQL (the service layer does it): that an item's category, and a movement's item, belong to the same branch |
| Tables (Phase 4) | `purchases` (enum `purchase_status` draft/posted/cancelled; `total_paise` computed by the server; who and when for posting and cancelling, with the reason), `purchase_lines` (`CHECK (quantity > 0)`, `CHECK (cost_price_paise >= 0)`; optional new MRP and selling price, applied at posting; `batch_no` and `expiry_date` stay empty until PD-02). A partial unique index on `(branch_id, vendor_id, lower(vendor_invoice_no))` where not cancelled stops one invoice being entered twice (D-19). Migration `0002_purchases` |
| Tables (Phase 5) | `customers` (client-wide; unique 10-digit `phone`, optional name), `bills` (enums `bill_status`, `payment_mode`; `fy` + `seq` unique per branch and `bill_no` unique; IST `bill_date`; subtotal, discount, signed round-off and total in paise; cancel fields; tax columns empty until PD-01), `bill_lines` (snapshot of the item's name, code, MRP and price; `CHECK (quantity > 0)`, `CHECK (discount_paise >= 0)`; GST columns empty), `bill_payments` (`CHECK (amount_paise > 0)`), `bill_sequences` (primary key `(branch_id, fy)`; the bill transaction takes the next number with `INSERT … ON CONFLICT DO UPDATE … RETURNING`). Indexes on bills by branch and date, cashier and date, and customer. Migration `0003_billing_and_customers` |
| Indexes (Task 7.3) | `bill_lines (bill_id)`, `bill_payments (bill_id)` and `bills (branch_id, created_at, id)`, from `EXPLAIN ANALYZE` on a year of data: a bill's view and receipt went from ~75 ms to ~7 ms, and the bills list from ~90 ms to ~13 ms. Migration `0004_bill_read_indexes`; it only adds indexes (`docs/performance.md`) |
| Retry-safe bills (D-35) | `bills.idempotency_key uuid` (nullable, unique `bills_idempotency_key_key` across every branch; many bills may have none) and `bills.request_hash text` (SHA-256 of what was sent with the key). Filled inside the bill transaction. Migration `0005_bill_idempotency`; it only adds two nullable columns and the constraint |
| Column conventions | ids: `bigint` identity read as JS numbers · timestamps: `timestamptz` · `updated_at` refreshed by Drizzle on update · rules that protect data (formats, uniqueness, single row) are database constraints, tested with raw SQL in `backend/test/schema/` |
| Checks | `npm run db:check [-- TEST_DATABASE_URL]` prints host/db (never credentials), PostgreSQL version, latency and client-side TLS |
| Migration journal | Drizzle keeps it in the separate `drizzle` schema; app tables live in `public` |

Rules for later phases (stock ledger, row locks, gapless bill numbers, branch scoping, integer paise) are in `AGENTS.md` → Domain invariants.

---

## 7. Frontend

| Aspect | How it works |
|---|---|
| Stack | Vite 8, React 19, Tailwind 4, React Router 7 (`createBrowserRouter`), TanStack Query 5 |
| API client | `src/api/client.ts`: base `/api/v1`, `credentials: 'include'`, unwraps the envelope. Throws `ApiError { code, message, status, details }` — including `NETWORK_ERROR` (server unreachable, status 0) and `BAD_RESPONSE` (non-JSON reply, e.g. Vercel's proxy-timeout page) |
| Error text | `src/api/errors.ts` `errorMessage()`: the dictionary text for the error code (`error.<CODE>` in `en.ts`), else the server's own wording for a 4xx refusal, else a generic line. A 5xx never shows server wording |
| Labels | Every label via `t('key')` from `src/i18n/en.ts`; keys are typed, so a misspelt key fails the type check (`isMessageKey` checks keys built at runtime, e.g. from an error code); Tamil later is a second dictionary (D-25) |
| Forms | `src/forms/fieldErrors.ts`: `validateForm(schema, values)` runs the same zod schema from `@ds/shared` that the server applies (first message per field); `serverFieldErrors` maps a 422's `body.field` details onto fields. The frontend does not depend on zod directly |
| Data fetching | TanStack Query. One retry only when the server was unreachable or failed (a waking free-tier backend, a proxy timeout), never for a 401/403/404/422; mutations are never retried (`auth/session.ts` `shouldRetry`) |
| Routing | `/status` is public. Everything else sits behind `AuthGate`, which waits for "who am I" and then follows `auth/routing.ts` `requiredRoute`, the only place that decides where a visitor must be (table below) |
| Who is logged in | One query, `['me']` (`auth/queries.ts`): the `/auth/me` reply, or `null` when nobody is (a 401 `UNAUTHORIZED` is an answer, not an error). The session cookie is httpOnly, so page scripts never see it. Re-checked when the window regains focus (30 s freshness), so a deactivation or branch change shows within seconds of coming back |
| Session rules, once for every call | `auth/queryClient.ts`: a 401 `UNAUTHORIZED`/`SESSION_EXPIRED`/`ACCOUNT_DISABLED` from any call ends the session and shows the reason on the login page; a 403 `NO_ACTIVE_BRANCH`/`PASSWORD_CHANGE_REQUIRED`/`BRANCH_NOT_ASSIGNED` reloads `me`; a wrong password (401 `INVALID_CREDENTIALS`) and a wrong current password (400) do not log anyone out |
| Cached data | `auth/cache.ts`: login, logout, a branch switch and any "nobody is logged in" answer remove everything cached for the previous user or branch, so one person's data never shows for the next |
| Permissions in the UI | Nav links and `RequirePermission` read `me.permissions` from the server (the same map the API enforces), never a role name. This is courtesy: the API checks every call itself |
| Accessibility | 44 px controls; every input has a label and is linked to its hint and error; errors are `role="alert"`, confirmations `role="status"`; inputs stay focusable (read-only, not disabled) while a request is sent, so keyboard users keep their place, and a second Enter during the request is ignored |
| Dev server | port 5173; proxies `/api` → `localhost:4000` |
| Page look (2026-12-03) | Every screen takes the billing screen's look, with the same controls and steps as before: a slim header at full width (since 2026-12-15 a navy bar with the main menu as tabs, `AppShell.tsx`; below 1280 px the tabs take a second row); data screens at full width, short forms (login, password, branch picker, settings) in a narrow centred card. The pieces live in `components/page.tsx`: `PageHeader` (title, badge, one muted line, the page's main buttons on the right), `SectionTabs` (Admin, Catalog and cashier Reports), dense table classes with sticky grey column heads and right-aligned tabular numbers, `PanelRow` (an edit form, confirmation or history opening in a full-width row under its table row), `rowButton`, `Figure` (a large headline number: bill and purchase totals, the day-end cash, the stock of the item being adjusted, import counts), `FilterRow` (search and filters in one row) and `NarrowPage`. Cards are flat (no shadow). Reports keep their A4 print exactly: `print:` classes undo the screen frame and tints |
| Counter look (2026-12-15) | The top bar and the billing screen use Anek Tamil (Latin and Tamil), bundled through `@fontsource-variable/anek-tamil`, and the till's own blues; both are set in `index.css` (`@theme` tokens, and `counter-look`, which also restyles the shared buttons and fields inside it). Other screens keep the default font and colours. The app's few pictures are inline SVGs in `components/icons.tsx` |
| Production build | `frontend/dist`: 649.1 kB JS (185.6 kB gzip), plus 42 kB Latin and 51 kB Tamil font files, after the counter look and its adjustable panel; over Vite's 500 kB chunk warning (§14); 637.4 kB after the page redesign, 613.5 kB at Checkpoint 6, 482 KB after Task 2.11, 348 KB before the login screens |
| Printing | `print/printReceipt.ts` prints the receipt from a hidden iframe, so the billing screen stays put; `print/receipt.css` sets an 80 mm page (72 mm content, monospace). Reports print on A4 without the menus (`print/report.css`). For silent printing at the counter, see `dev-setup.md` (`--kiosk-printing`) |

**Where a visitor is sent** (`requiredRoute`, in this order):

| Situation | Result |
|---|---|
| Logged out, opened a link to a page | `/login?next=<that page>`; after login they return to it (same-site paths only; absolute URLs, `//host`, backslashes and control characters are refused) |
| Logged out right after being logged in during this visit (logout, ended session) | a plain `/login` with no `next`: on a shared counter PC the next person may be a different role and starts from their own home (found in Task 2.10 testing: an Admin was sent to a cashier's last page) |
| Password change due | `/change-password`, and nothing else is reachable |
| Cashier without a usable active branch | `/select-branch` (with several branches: choose; with none: told to ask the Admin) or `/change-password` |
| Logged in, on `/login` or `/` | `next` if safe, else the role home: `/admin` for admin permissions, `/billing` for `bill:create`, else `/no-access` |
| `/select-branch` with fewer than two branches | the role home (nothing to choose) |

**Screens today:**

| Path | Screen | Notes |
|---|---|---|
| `/status` | Status page | API and database health, each line coloured by its own state; no login needed |
| `/login` | Login | Message for a wrong password; a notice when a session ended on its own; the password box is cleared after a failure |
| `/change-password` | Change password | Forced (with a notice, no cancel) after a first login or reset; otherwise from the header, confirming in place. A "show passwords" box helps with the long temporary passwords |
| `/select-branch` | Branch picker | Marks the current branch; reached from the header to switch |
| `/admin` | Admin hub | A card for each section the person may open |
| `/admin/branches` | Branches | List (20 per page), add, edit, deactivate (asks first), reactivate |
| `/admin/users` | Users | List with each user's branches; add; edit name; branch checklist for cashiers; reset password; deactivate (asks first) and reactivate. A new or reset temporary password appears once in a card with Copy and Done |
| `/admin/settings` | Settings | Business name, address, phone |
| `/admin/import` | Import | The Admin chooses a branch and a CSV file; the counts on success, a Row / Column / Problem table when the file has problems; a template to download (`public/import-template.csv`) |
| `/catalog` | Catalog | Opens the first of Items, Categories and Vendors that the person may use |
| `/catalog/items` | Items | Search by name, code or barcode (on Enter or Search), category filter, status filter (Active only by default); add, edit, deactivate (asks first), reactivate. Prices are typed in rupees |
| `/catalog/categories` | Categories | List, add, rename |
| `/catalog/vendors` | Vendors | Search by name, status filter; add, edit, deactivate (asks first), reactivate |
| `/stock` | Stock | The number in stock per item (cashier: their branch, with a category filter; Admin: chooses the branch), a Low stock badge, and **Show history** for the movement table |
| `/stock/adjust` | Stock adjustment | Pick the item and see its stock, − / + packs, a reason (a note for "Other"), a "stock X → Y" confirmation; below zero is caught on screen and by the server; the history afterwards. `stock:adjust` |
| `/purchases` | Purchases | List with status, vendor and date filters; Continue for drafts. `purchase:write` |
| `/purchases/new`, `/purchases/:id` | Purchase editor | A draft: one vendor box (type and pick), invoice number and date, lines through `ItemPicker` (barcode, then code, on Enter; else a name list). Prices per pack. Post asks first with the line count and total; a posted one is read-only with Cancel (asks for a reason) |
| `/billing` | Billing | The counter, laid out like a till (redesigned 2026-11-29; the current look, 2026-12-15, follows `docs/design-references/billing-mock.html`) so it fits one screen from 1366×768 up: full-width panels under the top bar, and on a large screen (1024 px up) the page never scrolls (the grid scrolls inside, and the selected line is kept in view). With less than 768 px for itself, the grid shows each line as a small block. An empty bill shows a picture and what to do. Left: the scan box (F2) and a dense grid of lines (No., item with code and stock, price per pack, quantity, line discount, total, ×); the line just scanned is selected and highlighted. Right, 348 px wide, or down to 280 px if the cashier narrows it (drag the edge, or Tab to it and press ← →; `PanelResizer.tsx`, `panelWidth.ts`; kept per browser in `localStorage`, put back by **Reset layout** or a double-click): a large total on blue with line and pack counts (`TotalPanel.tsx`, also in the payment step), subtotal / discount / round-off, the per-bill rounding box (D-34, off by default), the customer phone (F4) and **Pay** (F8). With the scan box empty, + / − change the selected line's quantity, Delete removes it, ↑ ↓ choose a line, Esc asks before clearing the bill. **Payment step** (`PaymentStep.tsx`, F8 or F9): cash for the whole total to start, ↑ ↓ switch cash / UPI / card / split, the cash received shows the change, Enter (or F9) saves and prints, Esc goes back to the bill; the bill behind is `inert`. Each draft sends one random `idempotencyKey` (`pages/billing/idempotencyKey.ts`: `crypto.randomUUID`, or `getRandomValues` on plain http), kept after a failed save and replaced once the bill is saved or cleared, so Save after a dropped connection is a retry, not a second bill (D-35). After a save, the notice has **Reprint receipt**. Short stock marks the lines. A key strip lists the keys |
| `/bills`, `/bills/:id` | Bills | Search by bill number or customer mobile, dates and status, paged. Detail: lines, totals and payments, **Reprint receipt**, and **Cancel** (`bill:cancel`) with a reason and a confirmation naming the bill and total |
| `/reports` | My reports (cashier) | **My day-end** (today by default: cash expected, UPI, card, the day in full, cancelled bills apart), **Stock**, **Low stock** for the branch. Print on A4 |
| `/reports/all` | Reports (Admin) | Any of the five reports for one branch or all, a day or a range (checked on screen), with branch or vendor subtotals and grand totals. Print on A4 |
| `/no-access` | No access | Shown when the role lacks the page's permission |

**Admin screens** (Task 2.11)

| Aspect | How it works |
|---|---|
| Structure | `AdminLayout` shows links to the sections the person may open (and "No access" if none). The sections are listed once in `admin/sections.ts` (address, permission, label); the hub, the links and the routes are all built from that list, and each section route also checks its own permission. The API checks every call regardless |
| Data | `admin/queries.ts`: lists keep the previous page on screen while the next loads. `admin/mutations.ts`: each mutation is a plain options object built from the QueryClient, so tests run it without React, and each refreshes what it makes stale (a branch change also refreshes the user lists, which show branches). Keys live in `admin/keys.ts`, all under `['admin', …]`, so logging out clears them |
| One-time passwords | `TemporaryPassword` shows a created or reset password until the Admin presses Done. Several can be on screen at once, so a second never replaces one that was not copied. The mutations that carry a password use `gcTime: 0`, so the cache drops the reply as soon as no screen is looking at it; the page holds it in state only while it is shown. If the browser refuses the clipboard, the card says so and the password can be selected by hand |
| Safeguards | Your own row has no Deactivate or Reset (the server refuses them too). Deactivate and Reset password ask inline first, with Cancel focused. The branch code is editable, with a hint that it appears on bill numbers, until the branch has a bill; then the server refuses a new code (`CODE_LOCKED`, Task 5.6) |
| Errors | `describeFailure` puts `DUPLICATE_CODE` and `DUPLICATE_USERNAME` next to their fields, server validation next to its fields, and anything else as one message |
| Limits | Lists page at 20. The branch checklist loads up to 100 active branches. No search or filters yet (`architecture.md` §14) |

**Catalog, stock and import screens** (Tasks 3.9–3.10)

| Aspect | How it works |
|---|---|
| Structure | The same split as the Admin area. `catalog/` holds the data layer (`keys`, `queries`, `mutations`, `filters` with the API paths, `forms`, `sections`); `stock/` holds `paths`, `keys`, `queries` and `display`; `admin/import.ts` the import call. `CatalogLayout` shows links to the sections the person may open; the header has one **Catalog** link (permission `item:write`) and a **Stock** link (`stock:read`) |
| Keys and refreshing | Keys start with `catalog` or `stock`, so logging out or switching branch clears them. An item change refreshes the item lists; a category change refreshes the category lists and drop-downs; an import refreshes stock, items and categories |
| The item form | Prices are typed in rupees and converted with `rupeesToPaise`, then checked by the same shared schemas the server applies (selling price at or below the MRP). Text that is not an amount, or a reorder level that is not a whole number, gets its own plain message. The API names the prices `mrpPaise` / `sellingPricePaise`, so errors are renamed to the form's `mrp` / `sellingPrice` fields. `DUPLICATE_CODE` / `DUPLICATE_BARCODE` land next to their fields |
| Search | Runs when asked (Enter or the Search button), not per keystroke, so a slow connection is not asked a question per letter. A new search or filter starts again from page 1 |
| Stock | `StockPage` reads `me.permissions`: with `report:all` (the Admin) it shows a branch drop-down of active branches and passes `?branchId=`; otherwise the cashier's own branch. The categories API cannot be asked about another branch, so the Admin sees no category filter or names (§14). Movement times are shown in Indian time (`lib/dates.ts`) whatever the computer's timezone |
| Import | `api.postCsv` sends the file's text as `text/csv` (the client otherwise sends JSON). A refused import's `details` are read by `importProblems` into the problems table; any other failure shows one message. The server's problem messages are shown as written (English), not through the dictionary |
| Limits | Lists page at 20; the category drop-downs load up to 100 categories; the Admin's branch drop-downs list active branches only |

**Worth knowing**
- A deactivated user sees "Wrong username or password" at login: the server gives the same reply for a wrong password, an unknown username and an inactive account, so the app never reveals which accounts exist. The Admin tells them.
- A visitor who isn't logged in makes one `GET /auth/me` that answers 401; the browser console lists it as a red network line. That is expected.
- After 6 seconds on the loading screen the app adds "Still connecting… the server may be waking up", for a sleeping free-tier backend.

---

## 8. Shared contract

`@ds/shared` holds what both ends must agree on, so a change is one edit and a type error on the other side:

| Export | Meaning |
|---|---|
| `rupeesToPaise`, `formatPaise` | Money as integer paise; Indian digit grouping (`₹1,00,000.00`) |
| `ApiSuccess`, `ApiFailure`, `ApiResponse`, `ApiMeta`, `ApiErrorBody` | The response envelope |
| `HealthStatus`, `LivenessStatus` | Health endpoint data |
| `PERMISSIONS`, `ROLE_PERMISSIONS`, `can` | The role → permission map (a backend test checks the roles match the database enum) |
| zod schemas and types for auth, branches, users, settings, categories, items, vendors, stock, the CSV import, purchases, customers, bills, adjustments and reports | Validation shared by the server and the forms. Includes `paginationSchema` / `Page<T>`, the query-string pieces `searchTextSchema` and `activeFilterSchema`, the item price rule (`SELLING_ABOVE_MRP_MESSAGE`), `phoneSchema` / `normalisePhone`, and the report result types |
| `MOVEMENT_TYPES`, `MOVEMENT_REF_TYPES`, `ADJUSTMENT_REASONS` | The ledger's vocabularies (a backend test checks they equal the database enums) |
| `computeLine`, `computeBill(lines, { roundOff })`, `roundToRupee`, `formatBillNo` | Bill math, used by the server (which decides) and the billing screen (which shows it): subtotal, line discounts, a signed round-off (exactly 50 paise rounds up; none when `roundOff` is false, D-34) and the total, in whole paise; numbers like `TPR/26-27/000123` |
| `businessDate`, `financialYear` | The IST business date and the April–March financial year (`26-27`), fixed at UTC+05:30 with no date library |

---

## 9. Security

Every measure is listed with the test or manual step that verifies it in [security-checklist.md](security-checklist.md) (Task 7.2). `backend/src/security.test.ts` walks every route from `API_MOUNTS` and fails when a route other than the open and session-only ones has no permission check, when a write route's audit actions are not named, or when an action has no test asserting it with `expectAudit`; it also checks helmet's headers.

| Area | As built | Coming |
|---|---|---|
| Transport | HTTPS on Vercel and Render (HSTS sent); TLS 1.3 with verified certificate to Neon; channel binding | production check in Tasks 7.5–7.6 (PD-03) |
| Headers | helmet defaults on every response (tested: HSTS, nosniff, X-Frame-Options, CSP, Referrer-Policy, COOP, no X-Powered-By) | — |
| CORS | explicit allow-list; production refuses `*` | — |
| Secrets | `.env` git-ignored and checked before every commit; staging secrets only in Render's dashboard; production config refuses insecure cookies | — |
| Errors | unexpected errors return a generic 500; stack and messages stay in server logs | — |
| Logs | one compact line per request (no headers, bodies or query strings); secrets redacted (§5.6) | — |
| Proxies | `trust proxy` configured | real-IP check via audit IPs (Task 2.5) |
| Auth | Login, logout, me, select-branch, change-password (§5.4); bcrypt cost 12, 72-byte limit, timing-safe for unknown usernames; 32-byte tokens stored as SHA-256; httpOnly SameSite=lax cookie; forced password change enforced by the server. Verified: a real login leaves neither password nor token in the logs (`request-log.test.ts`). Expired sessions are deleted at each login | — |
| Audit | `logAudit` in the same transaction as each change; login, failed login, logout, branch switch, password change (and failed change), and the setup of the client and first Admin are all audited. Redaction hides fields named like password / token / secret / hash, but leaves true/false values visible, so a flag such as `mustChangePassword` still shows what changed (an earlier version hid it; found and fixed in Task 2.7). Every write route's actions are named in `security.test.ts` and asserted by a test | — |
| Branch isolation | `activeBranchId(req)` on every branch-owned query; access ends immediately on unmapping or branch deactivation. Catalog, stock, purchase and bill queries filter by branch, so another branch's record is a 404; each resource has a cross-branch test (listed in the checklist). The cross-branch reads, stock and the Admin reports, are open only to `report:all` | — |
| Cross-site request forgery | Three layers: the session cookie is `SameSite=lax`; the API reads only `application/json` bodies, which a foreign site can't send without a CORS preflight; and the preflight is refused for any origin but ours. Tested (`auth.routes.test.ts`: text/plain and form bodies → 422, no cookie; foreign-origin preflight gets no allow-origin) and re-checked on staging through Vercel | — |
| Abuse | login rate limit (§5.2): 10 failures per IP + username in 15 minutes, 30 per username in an hour (proposed) | — |
| Dependencies | `npm audit --omit=dev`: 0 (2026-11-25, after the zod and body-parser upgrades); 13 moderate in dev-only tools remain (§14) | — |

---

## 10. Testing architecture

| Package | Runner | What | Count |
|---|---|---|---|
| shared | Vitest | money helpers, permission map, bill math, dates and financial years, zod schemas (access, catalog, stock, import, purchases, customers, bills, adjustments, reports) | 444 |
| database | Vitest | URL safety, TLS settings, env guard | 12 |
| backend | Vitest + Supertest | env, errors, envelope, logger redaction, middleware, auth and sessions, audit, admin APIs, the catalog, vendor, stock, import and purchase APIs (drafts, posting with its concurrency test, cancelling), the stock ledger service with its concurrency tests, operator scripts and the dev seed, the customer and bill APIs (bill numbers, creation and its concurrency tests, cancel, list, view, receipt), stock adjustments with their concurrency test, the four reports and the report routes with who sees what, the login rate limit, the request log, the route-level security checks, the volume seed, schema constraints of the access, catalog, ledger, purchase and billing tables (4 min 47 s on local PostgreSQL at the Phase 7 interim gate; 31 min against Neon at Checkpoint 5A) | 910 |
| frontend | Vitest (node) | labels, API client, routing rules, session rules, cache clearing, error text, form checks, Admin and catalog data hooks, paging, branch checklist, admin and catalog sections, stock display rules, the import call, clipboard, the purchase editor's conversions and data hooks, the bill draft and payment arithmetic, the bill and adjustment calls, the bills list and report addresses | 299 |
| **Total** (Phase 7 interim gate, 2026-11-29) | | | **1,665** |

**Backend test harness** (`backend/test/`):

```
globalSetup (once)   → guard: TEST_DATABASE_URL must exist and differ from the dev DB (host+port+name)
                     → wake the database (3 tries × 5 s, for Neon) → apply migrations to the test DB
setupFiles (each)    → point DATABASE_URL at TEST_DATABASE_URL before the app loads
tests                → createTestDb() (pool 20; { max } for bigger concurrency tests) / resetDb()
                       both refuse to run outside the harness
```

Backend test files run one at a time (they share one database), with 30 s timeouts sized for Singapore round trips. On local PostgreSQL a full `npm run verify` takes about 5½ minutes (the backend suite ~4¾; Phase 7 interim gate). It also runs `check:i18n` (Task 6.9), which fails on UI text written into a screen instead of the dictionary; against Neon the backend suite took 31 minutes at Checkpoint 5A. Nothing is run per task, and the gate runs at each checkpoint (`build-plan/README.md`, step 6).

---

## 11. Build and deploy pipeline

```
  local:   edit → commit → git push   (npm run verify runs at each checkpoint, not per task)
  GitHub:  main updated
  Vercel:  install + build frontend → atomic switch to the new version   (~30 s)
  Render:  npm ci → build packages + backend → db:migrate → start → health check passes
           → traffic switches → old instance gets SIGTERM                (~1–2 min)
```

- Deploys trigger on every push to `main`; there is no separate release step.
- The quality gate (`npm run verify`) runs **locally**, at each checkpoint (end of a phase). Since 2026-10-15 nothing is run per task, so code pushed between checkpoints is deployed to staging unchecked. Nothing in the pipeline re-runs the gate — see §14.
- Rollback: Render keeps previous deploys (one-click rollback); Vercel can promote an earlier deployment.

---

## 12. Free-tier limits and operations

| Service | Limit | Effect | Handling |
|---|---|---|---|
| **Render** Free | sleeps after **15 idle minutes**; **750 instance-hours/month** per workspace, shared by all free services | first request after sleep 30–60 s, which can exceed Vercel's 30 s proxy limit | reload once; optional keep-awake ping |
| **Neon** Free (wake it before work: `AGENTS.md` → Waking sleeping services) | sleeps after **5 idle minutes**; **100 CU-hours/month** per project (~400 h awake at 0.25 CU); storage cap | wake-up 1–3 s; over the hours cap the database is **shut off until next month** | let it sleep: Render's health check and the keep-awake ping use `/health/live`, which never touches the database |
| **Vercel** Hobby | non-commercial use only; 30 s proxied-request timeout | — | dev-only staging (D-31); production elsewhere |

**Optional keep-awake job** (user's choice): cron-job.org → `https://dept-store-api-staging.onrender.com/api/v1/health/live`, schedule `*/10 6-23 * * *`, time zone **Asia/Kolkata**. That keeps Render warm 06:00–24:00 IST (~540 h of 750) while Neon sleeps. Pinging every 4–5 minutes through the database would keep Neon awake ~540 h — over its ~400 h allowance. Render staff discourage keep-awake pings on the free tier.

---

## 13. Versions

Pinned exactly in `package-lock.json` (`.npmrc` → `save-exact=true`).

| Area | Version |
|---|---|
| Node.js | 24 LTS (local 24.19.0; Render `NODE_VERSION=24`; Vercel 24.x) |
| npm | 11 |
| PostgreSQL | 18.6 (Neon, and local for dev and tests) |
| TypeScript | **6.0.3** — pinned; 7.x breaks `typescript-eslint` |
| Express / helmet / cors | 5.3.0 / 8.3.0 / 2.8.6 |
| zod | 4.6.7 (from 4.6.5 for GHSA-mrhx-c7xc-m3w5, Task 7.2) |
| express-rate-limit | 8.7.4 (the login limits) |
| pino / pino-http | 10.4.0 / 11.0.0 |
| drizzle-orm / drizzle-kit / pg | 0.45.4 / 0.31.11 / 8.23.1 |
| dotenv | 18.0.7 |
| csv-parse | 7.0.3 (the CSV import) |
| React / React Router / TanStack Query | 19.3.0 / 7.18.4 / 5.104.1 |
| Vite / @vitejs/plugin-react / Tailwind | 8.3.4 / 6.1.2 / 4.3.3 |
| Vitest / Supertest / tsx | 5.0.3 / 7.3.1 / 4.23.15 |
| ESLint / typescript-eslint / Prettier | 10.12.0 / 8.71.1 / 3.9.9 |

---

## 14. Known gaps

| Gap | Impact | Plan |
|---|---|---|
| No CI: the gate isn't re-run on GitHub | a push that skipped `npm run verify` still deploys | Add a GitHub Actions workflow running `npm run verify` on every push (needs the user's OK; uses a test DB secret) |
| Render's port-detection probe (`HEAD /`) logs a 404 warning on each deploy | cosmetic | Not a security item, so left by Task 7.2; proposed: answer `HEAD /` with 204, or leave it (user's choice) |
| Graceful shutdown not yet observed (Windows can't send SIGTERM) | unverified behaviour | Check Render logs for `Shutting down` on the next deploy |
| A hop count can be spoofed when the origin is reachable directly (confirmed: a made-up `X-Forwarded-For` sent straight to Render was recorded; through Vercel it is overwritten) | anyone calling `…onrender.com` instead of the Vercel address can pick the IP the server records | Accepted on dev-only staging. Production must reach the app only through its front proxy (network rules or a shared secret header), and Task 7.1 also limits failures per username. `TRUST_PROXY` must be measured again for every environment (AWS too): `dev-setup.md` §11 |
| Login takes about 2 s on Render Free (median 2.08 s through Vercel, 1.6–2.4 s; ~0.4 s on the dev PC) | slow-feeling login on the free staging CPU (0.1 CPU); bcrypt cost 12 is deliberate | Decide at Checkpoint 2: keep 12 (production hardware will be faster), or make the cost a setting |
| The per-username login limit can be used to lock an account: 30 wrong passwords from anywhere lock it for up to an hour | a nuisance attack on a known username | The price of a spoofable IP (row above); the user confirms the limits |
| Searching bills by part of a bill number reads every bill of the branch (`ILIKE '%…%'`, ~100 ms at a year of data) | slower with years of bills | A trigram index (`pg_trgm`) or prefix search, if it becomes slow (`performance.md`) |
| Failed logins store the attempted username in `audit_logs` | someone who types their password into the username box would have it stored | Task 7.2 left it for the user: keep as is (useful for spotting attacks), or store only a hash for usernames that don't exist |
| `npm audit`: 13 moderate, 0 high, all in dev-only tools: `esbuild ≤0.24.2` inside `drizzle-kit` (still in the newest, 0.31.11) and `minimatch` inside `eslint` / `typescript-eslint` | none at runtime (`npm audit --omit=dev` reports 0) | esbuild accepted since Task 1.4; minimatch proposed as accepted until `typescript-eslint` 8.74 is checked against TypeScript 6.0. Never `npm audit fix --force` (it downgrades drizzle-kit) |
| Screens (pages, shell, route guard) have no automated tests; only the logic behind them does (routing, session rules, cache, error text, form checks) | a broken screen, as opposed to broken logic, is caught only by a manual browser check (the counter checklist, Task 5.11, is still waiting for its run) | Component tests need extra packages (Testing Library and a DOM environment, or Playwright), which need approval. Most worth it for the billing screen, where a UI regression costs most |
| Field messages from the `@ds/shared` schemas ("Enter the username", …) are English text, not `t()` keys | forms would still show English field errors once the Tamil dictionary exists (FP-07) | When FP-07 starts, make the schemas return message keys and translate them in the frontend |
| The Admin's branch and user lists have no search or filters (the catalog lists do), and the cashier branch checklist shows at most 100 active branches | a store with many staff pages through users 20 at a time; more than 100 branches would hide some in the checklist | Add search and a role/status filter when a client needs them (the API already filters users by role and status); the 100-branch limit is far beyond a department store chain |
| The Admin's stock list has no category filter and no category names | the categories API cannot be asked about another branch, so the screen has nothing to filter or label with | A small API change: the category name in each stock row, or `?branchId=` on categories |
| The Admin's branch drop-downs (Stock, Import) list active branches only | a deactivated branch's stock cannot be viewed, nor can a file be imported into it | Include inactive branches there when a client needs it |
| The CSV import's speed is measured only for 1,000 rows | a file near the 5 MB cap (tens of thousands of rows) needs proportionally more database round trips and could approach Vercel's 30 s proxy limit | Measure on staging with a large catalogue before go-live; split the file if needed |
| The import's problem messages are the server's English text, and the catalog and stock screens show other server text only through the dictionary | not translatable once Tamil exists (FP-07) | Return message keys with the problems when FP-07 starts |
| Since 2026-10-15 nothing is run per task, so tasks pushed between checkpoints deploy to staging unchecked | a broken task can reach staging until the next checkpoint | Accepted for speed; the first gap (a GitHub Actions run of the gate on every push, not waited for) would catch it |
| npm warns on every install that the install scripts of `bcrypt` and `esbuild` are not on its `allowScripts` list | none today: bcrypt's prebuilt binary loads and esbuild uses its platform package (the auth tests pass from a clean install) | Review with `npm approve-scripts` if npm starts enforcing the list |
| The frontend bundle is 649.1 kB (after the 2026-12-15 counter look; 637.4 kB after the 2026-12-03 page redesign, 613.5 kB at Checkpoint 6, 524 kB at Checkpoint 3), over Vite's 500 kB chunk warning | every `npm run build` prints the warning; nothing breaks, but the first page load grows with each phase | Split by route with `React.lazy` when the size starts to matter; raise the limit only knowingly |
| Performance was measured on the dev PC only, with no network between the app and the database, and one request at a time (`performance.md`) | production times will add the app ↔ database round trips | Measure in the production region at the go-live rehearsal (Task 7.6) |
| Production platform undecided (AWS leaning) | backups, the deploy kit and the go-live rehearsal (Tasks 7.4–7.6) are BLOCKED | PD-03: the user decides it with their manager at go-live |

---

## 15. Keeping this document current

Update this file in the same change whenever any of these change: hosting or service settings, environments or URLs, packages or the build, the middleware order, endpoints, environment variables, the test harness, or pinned versions. Business rules belong in `pending-decisions.md`; build steps in `build-plan/`.
