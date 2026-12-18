# Dropshipping rollout status

Implementation branch: `codex/dropship-portal`.

Confirmed Ride Adventure terms: pay later, 3 days from order placement;
GST-inclusive fixed unit prices INR 14,600 for the 16K category and INR 17,200
for the 19K category. These are business configuration, not universal defaults.
Historical prices must retain their original recorded values.

Implemented: dealer identity lookup, dealer-scoped order queries, Woo catalogue
reads through explicit category mappings, server-priced checkout with request
idempotency, private payment receipt uploads, manually reviewed partial payments,
proforma PDF endpoint, initial dealer UI and administrator order/payment overview.

Review deployment only. Remaining gates before dealer operational handover:

- Add and test dealer management, invitation/password handover and price/term editing.
- Add idempotent Woo order sync with reconciliation after ambiguous responses.
- Integrate Ops shipping without duplicating orders or bookings; keep pay-later
  shipping independent of payment and require prepaid verification before shipping.
- Add receipt preview, payment submission history, statements and outstanding
  balance display for dealers.
- Audit historical source systems; reconcile shipment and payment evidence before
  importing. Initial Ops search found six matching Woo billing records; that is
  not proof that history is complete or bank balances are reconciled.
- Exercise PostgreSQL migration, payment-review concurrency, Auth and dealer
  isolation against a disposable database, including negative API tests.
- Back up production before applying the reviewed migration. The foundation migration was applied on Saipi after a verified custom-format
  backup and a successful transactional rollback rehearsal. A separate TEST
  dealer account and 38 kit catalogue mappings were created for local testing.
- Configure and validate Cloudflare DNS/tunnel only after validated main release.
- Local test login and live Woo catalogue display have been verified in-browser.
  Local test orders persist on Saipi under the separate TEST dealer; no Woo order
  creation or shipping integration is active. Credentials remain outside Git.
- Create Ride Adventure auth identity and dealer configuration, verify login and
  complete live account testing without creating real bookings for test purposes.

Do not hand over for operational use until these gates pass. The user authorized
a live review deployment before handover. Follow `docs/DEPLOYMENT.md`.

## Historical import

`scripts/import-dropship-history.mjs` reads private Ops/Woo snapshots from paths
outside Git and requires an explicit destination dealer UUID. It previews by
default; `--apply` inserts missing orders. Source Woo IDs are unique, and an
existing order assigned to another dealer stops the import. Existing imported
orders are not silently overwritten. Review newer evidence before updating one.

The local TEST dealer now contains nine matching Ride Adventure source orders.
Two cancelled Ops orders are absent from live Woo and have conflicting payment
evidence; they remain visible with review notes, excluded from recorded unpaid.
Historical dates, line prices, original order numbers and carrier evidence are
retained. Source-paid is not independent bank verification. Historical due dates
remain unset because current credit terms do not establish past agreements.
Migration backup and customer snapshots stay outside Git.

Live review preparation: Ride Adventure now has a separate auth identity; the
imported history belongs to that dealer. The original test identity has an empty
dealer profile for isolation checks. Credentials are stored outside Git.
Linked shipment status/AWB data is read from Ops on each order refresh.
