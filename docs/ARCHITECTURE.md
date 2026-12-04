# DEMIA OS — Architecture

Source of truth for scope: *DEMIA OS Product Requirements Document v1.0*. Deviations are recorded in [COMPLETION.md](COMPLETION.md#changes-from-the-prd).

## 1. Decisions (ADR summary)

| # | Decision | Why |
| --- | --- | --- |
| 1 | **Modular monolith** in one Next.js app: UI (server components) → server actions → domain services → Prisma/PostgreSQL | One deployable, transactional consistency across modules (PO ↔ stock ↔ cash), small team. Services have no UI dependencies, so an API layer or workers can be added later. |
| 2 | **PostgreSQL** as the only system of record | Transactions, row locks, CHECK constraints, triggers, `numeric` money. |
| 3 | **Ledger, not balances**: stock = sum of `InventoryMovement`; cash = opening balance + `CashTransaction` | Balances can always be re-derived and reconciled; corrections are reversals, never edits. |
| 4 | **Money as `numeric(18,4)` + decimal.js**, banker's rounding to 2 dp only for display/allocation | No float drift in totals, margins or landed-cost allocation. |
| 5 | **Server-side RBAC** `resource:action`, default deny, optional location/supplier scope | UI hides what you can't do; services still enforce it on every call. |
| 6 | **Approvals carry a snapshot and a version guard** | If the record changes after submission the request is invalidated, so nobody approves something different from what they saw. |
| 7 | **Calculation version** (`kpi-1.0.0`) stamped on outputs; zero denominators → `N/A` | KPIs are reproducible and never show a misleading 0%. |
| 8 | Synthetic **demo organisation** flagged `isDemo` | Demonstrates every flow without touching real data; every demo record is visibly marked. |

## 2. Layers

```
src/app/(app)/**/page.tsx    Server-rendered screens (read via Prisma with org/role scope)
src/app/actions.ts           Server actions: parse form → call service → revalidate; map DomainError to inline messages
src/app/api/documents/...    Authenticated file download (audited)
src/server/services/*.ts     Domain services — all writes, all business rules, all permission checks
src/server/{auth,rbac,audit,approvals}.ts   Identity, permission matrix, audit writer
src/domain/*.ts              Pure functions: KPIs, SKU matrix, scheduling (unit-tested, no I/O)
prisma/schema.prisma         Data model;  prisma/migrations  SQL incl. integrity constraints
```

## 3. Module map (services)

| Service | Owns |
| --- | --- |
| `collections` | Seasons, collections, line plan, milestone project (7 milestones back-scheduled from launch), plan approval & snapshots, readiness, rescheduling with dependency propagation |
| `product` | Styles, colorways, SKU matrix, price history, design revisions, samples, tech pack versions + BOM, cost versions (estimate → locked) |
| `procurement` | Suppliers, POs (require an approved tech pack), MOQ check, approval → payment schedule (30/70) + production order, production stages & forecast, invoices (duplicate guard), payments → cash, receiving (partial, idempotent, landed-cost allocation, rejects to quarantine) |
| `inventory` | Movement posting (idempotent, advisory lock per SKU × location, no negative sellable stock), reservations, transfers via in-transit, adjustments via approval, reversals, stock matrix |
| `sales` | Order ingestion (idempotent per channel + external ID, reserves stock), fulfilment (posts sale + captures unit cost), cancellation, partial returns with restock/damage, CSV import with row-level errors |
| `finance` | Sales facts, management P&L, cash position, 13-week cash forecast (actual / committed / estimated), open commitments, inventory at cost |
| `dashboard` | CEO command center, stock aging |
| `alerts` | Rule evaluation with de-duplication and auto-resolve (overdue milestones, payments due, expiring documents, production delays) |
| `approvals` | Request, decide (approve / reject / request revision), invalidate on change, no self-approval for high-risk types |
| `records` | Decision journal, documents (versioned, sha256, confidentiality levels, private storage) |

## 4. Data model (core relationships)

```
Organization ─┬─ Location (WAREHOUSE | STORE | IN_TRANSIT)
              ├─ Membership ─ RoleAssignment(role, location?, supplier?) ─ Role ─ Permission
              ├─ Season ─ Collection ─ CollectionStyle ─ Style
              │                     └─ Project ─ Task ─ TaskDependency
              ├─ Style ─ Colorway ─ Sku ─ SkuPrice (effective-dated)
              │       ├─ DesignRevision · Sample · CostVersion
              │       └─ TechPackVersion ─ BomLine ─ Material ─ SupplierMaterialOffer ─ Supplier
              ├─ PurchaseOrder ─ PoLine(sku, techPack) ─ ReceiptLine ─ Receipt
              │               ├─ PaymentSchedule → CashTransaction
              │               ├─ SupplierInvoice
              │               └─ ProductionOrder ─ ProductionStageEvent
              ├─ InventoryMovement (append-only) · CostLayer · Reservation · Transfer
              ├─ SalesChannel ─ SalesOrder ─ OrderLine ─ ReturnLine
              ├─ CashAccount ─ CashTransaction (append-only) · Expense · BudgetVersion ─ BudgetLine
              ├─ ApprovalRequest ─ ApprovalEvent (append-only) · Alert · Notification · Decision
              ├─ Document ─ DocumentVersion
              └─ AuditEvent (append-only)
```

Every business table carries `organizationId`; every query filters by the signed-in actor's organisation (tenant isolation is covered by integration tests).

### Database-level guarantees (`migrations/*_integrity_constraints`)

- CHECK constraints: positive quantities, received + rejected + cancelled ≤ ordered, returns ≤ sold, transfer from ≠ to, non-negative prices, sane date ranges.
- Triggers reject `UPDATE`/`DELETE` on `InventoryMovement`, `AuditEvent`, `ApprovalEvent`, `CashTransaction`.
- Unique idempotency keys per organisation on movements, receipts, returns and cash transactions; unique `(channel, externalId)` on orders; unique `(supplier, invoiceNumber)` on invoices.
- `stock_balance` view for reconciliation.

## 5. Conventions

- **Money:** stored in the transaction currency with `fxRateToBase`; reports in the organisation's base currency. Display rounding only.
- **Quantities:** integers; signed on the ledger (+ in, − out).
- **Time:** stored UTC; displayed in `Asia/Yerevan`. Business dates (`@db.Date`) for due/launch dates.
- **Identifiers:** human codes (`DM-TP-101`, `DM-TP-101-BLK-S`, `PO-00004`, `GR-00006`) unique per organisation; code changes keep an alias.
- **Status:** always shown as text + shape, never colour alone.
- **Unfinished features** are shown as *Planned* and do not display invented numbers.

## 6. Key calculations (src/domain/kpi.ts)

- Net sales = Σ(qty × price − discount) − returned share, excl. tax.
- COGS = Σ(net units × captured unit cost); returned-and-restocked units come back at cost.
- Gross margin = gross profit ÷ net sales (N/A if net sales = 0). Weighted, never averaged.
- Contribution = gross profit − channel fees − variable selling expenses. Operating profit = contribution − operating expenses (variable costs counted once).
- Landed cost = factory price + freight & duty + packaging + quality. Receipt freight/duty allocated by units or value with remainder on the last line.
- Available = sellable on hand − active reservations. Sell-through = net sold ÷ (beginning + received + net transfers in).
- 13-week cash: closing = opening + receipts − payments; committed = unpaid PO schedules and expense due dates; estimated = trailing 8-week sales run-rate (labelled as an assumption). Forecasts never write actuals.

## 7. Security

Sessions: random 32-byte token, only its SHA-256 stored, httpOnly + SameSite=Lax (+ Secure in production), 12-hour expiry, revocable. Passwords: bcrypt. Middleware redirects anonymous users; every service call re-checks permission and organisation. Files are stored outside `public/` and served only through the authenticated download route, which checks confidentiality level and writes an audit event. Security headers (X-Frame-Options DENY, nosniff, referrer policy) in `next.config.mjs`. No secrets in client code; `.env` is git-ignored.

## 8. Testing

| Layer | Location | Covers |
| --- | --- | --- |
| Unit | `tests/unit` | KPI formulas incl. PRD fixtures, N/A rules, SKU matrix, size curves, dependency cycles, forecast propagation |
| Integration | `tests/integration` | Phase 1 gate (collection → 15 SKUs → tech pack approval → readiness), Phase 2–3 gate (partial receipt 100/60/5/35, landed cost, transfer, sale, partial return, idempotent replays, concurrency on the last unit, approval invalidation, self-approval block, cross-tenant isolation, unit economics 120/20%/32/8 → 56), documents & decisions |
| E2E | `tests/e2e/workflows.mjs` | Every role × every screen, refusal of restricted screens, receipt through the UI, decision through the UI |

Integration tests run against a dedicated `_test` database that the global setup drops and re-migrates.
