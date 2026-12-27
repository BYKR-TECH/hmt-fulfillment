# Development and releases

Use a feature branch and pull request to `main`. Validated commits on `main` deploy automatically to `saipi`. See [the deployment guide](docs/DEPLOYMENT.md) for checks and rollback.

# Hold My Throttle Operations CRM

This repository now contains a Next.js internal Operations CRM for Hold My Throttle.

The CRM manages orders from WooCommerce, Wix, and manual entry; fulfillment; packing; shipment booking; pickup and delivery tracking; support; integration errors; and audit history in Supabase.

## WhatsApp order updates (Raspberry Pi)

The automation can send one WhatsApp update for each shipment milestone: booked, picked up, dispatched, in transit, out for delivery, and delivered. It uses `wacli` as a linked WhatsApp Web device and deliberately stays disabled until explicitly enabled.

On the Pi, install the `wacli` release binary for its architecture at `/usr/local/bin/wacli`, then pair it as the `saipi` user:

```bash
sudo -u saipi /usr/local/bin/wacli auth
sudo -u saipi /usr/local/bin/wacli doctor --connect
sudo cp deploy/wixdelhivery-wacli-sync.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now wixdelhivery-wacli-sync.service
```

Set `WACLI_ORDER_UPDATES_ENABLED=true` in `/home/saipi/wixdelhivery/.env` only after pairing a dedicated business number and confirming customer WhatsApp opt-in. Then restart `wixdelhivery.service`. The app records each outbound message in `customer_messages`, preventing duplicate updates for the same order and milestone.

Detailed deliverables:

- [Operations CRM architecture](docs/OPERATIONS_CRM.md)
- [Operator test cases](docs/OPERATOR_TEST_CASES.md)

## Run the CRM

```bash
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:3000`.

The CRM runs with seeded demo data when Supabase env vars are missing. Set these for persistence:

```text
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
AUTH_REQUIRED=true
```

Apply schema:

```bash
supabase db push
psql "$SUPABASE_DB_URL" -f supabase/seed.sql
```

Sync all Wix orders and Wix fulfillment tracking details into Supabase:

```bash
npm run sync:wix-crm
```

The sync walks Wix order search cursors, persists every order, and for fulfilled/partially fulfilled orders calls Wix fulfillments to store AWB, courier, and tracking links when present. Use a smaller page size if Wix is slow:

```bash
WIX_SYNC_PAGE_SIZE=25 npm run sync:wix-crm
```

## Next.js CRM Routes

- `/` dashboard
- `/orders`
- `/orders/[id]`
- `/packing`
- `/shipments`
- `/pickup`
- `/integration-errors`
- `/settings`

## AWB Creation

The app defaults to calling Delhivery's package API and creating an AWB:

```text
CREATE_AWB_ON_BOOK=true
```

Set this to `false` only when you want the app to keep orders in a local pending queue.

If you use a Wix API key as `WIX_AUTH_TOKEN`, Wix also requires `WIX_SITE_ID` for eCommerce order calls. The site ID is in the Wix dashboard URL after `/dashboard/`.

## Supabase Fulfillment Store

Apply the schema in `supabase/migrations/001_fulfillment_schema.sql`, then set:

```text
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
```

When these values are present, the app writes orders, customers, shipments, attempts, and audit records to Supabase. Without them, it keeps using `data/shipments.json`.

Import existing local shipment records after Supabase is configured:

```bash
npm run import:shipments
```

Backfill all Wix orders into Supabase after Supabase is configured:

```bash
npm run backfill:wix-orders
```

Keep Supabase orders updated automatically by enabling the background Wix sync:

```text
WIX_ORDER_SYNC_ENABLED=true
WIX_ORDER_SYNC_INTERVAL_MINUTES=5
WIX_ORDER_SYNC_PAGE_SIZE=25
WIX_ORDER_SYNC_MAX_PAGES=1

# WooCommerce Ops-native pull (fail-closed)
WOO_ORDER_SYNC_ENABLED=false
WOO_BASE_URL=
WOO_CONSUMER_KEY=
WOO_CONSUMER_SECRET=
WOO_ORDER_SYNC_INTERVAL_MINUTES=15
WOO_ORDER_SYNC_PAGE_SIZE=25
WOO_ORDER_SYNC_MAX_PAGES=3
WOO_ABANDONED_CHECKOUT_SYNC_ENABLED=true
WOO_ABANDONED_CHECKOUT_SYNC_PAGE_SIZE=50
WOO_ABANDONED_CHECKOUT_SYNC_MAX_PAGES=10
WIX_REQUEST_TIMEOUT_SECONDS=30
```

The sync sorts Wix orders by `updatedDate` and upserts the newest pages into Supabase on each interval.

Courier partners are selected through an adapter layer. Delhivery is active; Shree Maruti is scaffolded and returns explicit not-configured errors until credentials and API schema are added.

Delhivery shipping mode defaults to Express/Air:

```text
DEFAULT_SHIPPING_MODE=Express
```

Use `DEFAULT_SHIPPING_MODE=Surface` only when you want surface shipments.

International Wix shipping method mapping:

```text
Wix method containing "express"  -> Delhivery Deferred Express
Wix method containing "standard" -> Delhivery DLV Saver
```

International orders are kept pending/no-AWB in this app until your Delhivery account provides an enabled international order creation API endpoint.

International cost display uses Delhivery's account-enabled rate API if you provide one later. Until then, configure a local rate card:

```text
INTERNATIONAL_RATE_CARD_JSON={"US":{"Deferred Express":[{"uptoGrams":500,"amount":1200,"tatDays":"5-8"}],"DLV Saver":[{"uptoGrams":500,"amount":900,"tatDays":"8-12"}]}}
```

## Notes Before Production

### Daily Google Sheets, order digest, and Chatwoot tracker

The daily job reads the Wix orders already synced into Supabase. It replaces two tabs in the configured spreadsheet: `All Orders` (one row per order item) and `Sourcing View` (active, non-cancelled quantity grouped by SKU). It posts the order digest and a Chatwoot tracker for the prior completed calendar day (00:00–24:00 in `Asia/Kolkata`) to Discord. The Chatwoot tracker includes conversations opened and resolved during the day, the current open/pending backlog, and open/pending counts per assignee (including unassigned conversations).

The Discord paid-order total is converted to INR using fixed operations rates: 1 INR = 0.011 USD, 0.009 EUR, 0.008 GBP, or 0.011 AUD. Conversion divides the foreign amount by its rate before summing; EUR 200 + INR 16,000 displays INR 38,222.22. Missing currencies default to INR for legacy orders. Unsupported currencies are excluded from the INR total and listed separately in the report. These are fixed rates, not live exchange rates, and the report always displays INR.

Create a Google Cloud service account with the Google Sheets API enabled, share the target spreadsheet with that service account's email as an Editor, then add these server-only values to `.env`:

```text
GOOGLE_SHEETS_SPREADSHEET_ID=your-spreadsheet-id
GOOGLE_SERVICE_ACCOUNT_EMAIL=service-account@project.iam.gserviceaccount.com
GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\\n...\\n-----END PRIVATE KEY-----\\n"
DISCORD_ORDERS_WEBHOOK_URL=https://discord.com/api/webhooks/...
# Optional; defaults to DISCORD_ORDERS_WEBHOOK_URL.
DISCORD_CHATWOOT_WEBHOOK_URL=https://discord.com/api/webhooks/...
DISCORD_APPLICATION_PUBLIC_KEY=discord-application-public-key
OPERATIONS_TIMEZONE=Asia/Kolkata
DAILY_ORDER_GOAL=5
```

Before posting, the order report reconciles the completed reporting day directly from WooCommerce using UTC creation-date bounds and all result pages. Reconciliation or Google Sheets failures stop the Discord post, so incomplete data is not announced as a successful daily report.

The order report uses `POST /api/integrations/orders/export` at 00:00 IST. The independent Chatwoot report uses `POST /api/integrations/chatwoot/daily-report` at 00:02 IST. A failure in either service cannot retry or block the other. Enable both systemd timers after deployment:

```bash
sudo cp deploy/wixdelhivery-order-export.{service,timer} /etc/systemd/system/
sudo cp deploy/wixdelhivery-chatwoot-report.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now wixdelhivery-order-export.timer wixdelhivery-chatwoot-report.timer
```

For the Discord bot command, create an application command named `orders24` in the Discord Developer Portal and set its interactions endpoint to `https://your-domain/api/integrations/discord/interactions`. Set `DISCORD_APPLICATION_PUBLIC_KEY` from the same application. Discord signs every interaction; the endpoint rejects unsigned requests.

- Confirm your exact Delhivery account-required fields, especially GST, HSN, pickup location, dimensions, and COD behavior.
- For shipments over INR 50,000, Delhivery requires an e-way bill value in the payload.
