# Module completion matrix

Status as of 4 December 2026. **Built** = persisted records, authorised actions, validation, audit where required, and covered by tests. **Partial** = core flow built, named gaps listed. **Planned** = flagged in the app, nothing simulated.

| # | PRD module | Phase | Status | What works | Gaps / next |
| --- | --- | --- | --- | --- | --- |
| — | CEO command center | 1 | Built | KPIs with period comparison and data freshness, collection readiness, approvals queue, alerts, category contribution, 13-week cash, stock aging, recent changes | Personal layout preferences |
| 1 | Collections | 1 | Built | Seasons, collections, line plan with planned revenue/margin vs target, readiness checks, plan approval with frozen snapshots, launch-date change with reason, milestone plan | Duplicate collection is in the service, not yet in the UI |
| 2 | Design & product development | 1 | Built | Stage tracker, revisions, sample request and fit review (reject → correction task), tech pack versions with BOM, submit for approval | File attachments on revisions |
| 3 | Product / SKU catalog | 1 | Built | Colorway × size matrix, unique SKU codes, barcodes field, price history, code aliases | Barcode generation |
| 4 | Materials | 2 | Partial | Library, supplier offers, certification expiry, where-used | Create/edit materials in the UI (seeded or via service today) |
| 5 | Projects | 1 | Built | Baseline vs forecast timeline, dependency propagation, launch-risk alerts, weighted progress | Task creation UI beyond collection milestones |
| 6 | Suppliers & procurement | 2 | Built | PO only on approved tech pack, MOQ with exception reason, approval with snapshot, payment schedule, invoices (duplicate flag), payments to cash, cancel open quantity | Supplier creation UI; supplier portal for `supplier_external` role |
| 7 | Production | 2 | Built | Production order per PO, stage events (going back needs a reason), ship-date forecast with delay alert | — |
| 8 | Logistics & quality | 2 | Partial | Partial receipts, rejects to quarantine, freight/duty allocation, idempotent posting | Inspection checklists, defect codes |
| 9 | Sales | 3 | Built | Idempotent order ingestion, CSV import with row errors, fulfilment, cancellation, partial returns with refund + tax | Live Shopify/POS connectors (not connected) |
| 10 | Inventory | 2 | Built | Append-only ledger, stock matrix, reservations, transfers via in-transit, adjustments via approval, reversals, ledger view | Cycle-count sheets |
| 11 | Merchandising | 3/4 | Planned | — | Open-to-buy (formula exists in `kpi.ts`), size-curve and markdown planning |
| 12 | Retail (store) | 3 | Partial | Store-scoped manager role sees only its location's stock and orders | Store targets, staff shifts |
| 13 | Finance | 3 | Built | Management P&L, cash position, cash movements, commitments | Statutory accounting stays in the accounting system |
| 14 | Budgeting & forecasting | 3 | Partial | Budget vs actual, 13-week cash forecast with stated assumptions | Budget editing UI and approval flow |
| 15 | Profitability | 3 | Built | Unit economics per style, category contribution, weighted margins | Channel-level P&L view |
| 16 | Marketing analytics | 4 | Planned | Formulas (ROAS, MER, CAC) unit-tested | Needs ad-platform data |
| 17 | Campaigns & assets | 4 | Planned | — | — |
| 18 | CRM & community | 4 | Planned | Customer table with consent fields | Profiles, segments, consent UI |
| 19 | Influencers | 4 | Planned | Ledger supports `GIFT_ISSUE` movements | Roster, contracts, attribution |
| 20 | Team | 4 | Planned | Departments, memberships, roles | Org chart, workload |
| 21 | Contracts & documents | 1/4 | Built | Upload, versioning, sha256, confidentiality levels, expiry alerts, audited private download | E-signature |
| 22 | Brand knowledge | 4 | Partial | Wordmark, colour, type, product imagery from the storefront | Asset approval and usage rights |
| — | Approvals | 1 | Built | Collection plan, tech pack, PO, stock adjustment; snapshot, invalidation on change, no self-approval | Budget and discount approvals |
| — | Alerts | 5 | Built | Rule-based, de-duplicated, auto-resolving | User-configurable thresholds |
| — | Decision journal | 5 | Built | Hypothesis, action, baseline/target, review date, outcome and retrospective | Links to source records |
| — | AI intelligence | 5 | Planned | — | Evidence-linked briefings once data is reliable; no AI output is shown today |
| — | Audit log | 0 | Built | Append-only, before/after, filters | Export |

## Verified in this environment

- `npx prisma migrate deploy` on an empty database, then `npm run db:seed` (18 styles, 138 SKUs, 276 orders, 600 ledger movements).
- `npm run typecheck` and `npm run build`: pass.
- `npm test`: 5 files, 32 tests pass (unit + integration against PostgreSQL 16).
- `npm run test:e2e`: 8 roles × 19 screens render without server errors; restricted screens refuse; receipt and decision posted through the UI.

## Assumptions

- Base currency USD for the demo (storefront prices are AMD; FX rates are supported per order). Real base currency is a setting.
- Default supplier terms 30 % deposit on approval, 70 % balance on due date.
- Cash forecast sales receipts = trailing 8-week average net sales, no seasonality.
- Channel variable cost % is set per channel (demo: online 12 %, store 3 %).
- All demo people, suppliers, orders and money are synthetic; storefront photos are layout references.

## Known limitations

- No live integrations: e-commerce, POS, accounting, bank, ad platforms and email are shown as *Not connected*. Sales arrive by CSV import.
- Single sign-in method (email + password). No MFA or SSO yet; the schema has an `mfaEnabled` flag.
- Files are stored on the server's disk (`STORAGE_DIR`); move to object storage before multi-instance deployment.
- No background job runner: alerts are evaluated when the Overview or Alerts page loads, not on a schedule.
- Not production-ready until security review, backup/restore drill and business UAT are done (PRD definition of done).

## Changes from the PRD

- Phases 4–5 deferred, as the PRD's delivery principle allows, until Phase 1–3 data is reliable.
- AI features are not stubbed or mocked; the Intelligence page states what will be built.
