# Hold My Throttle Operations CRM

## Database Schema

Apply existing migrations plus `supabase/migrations/004_operations_crm.sql`.

Core tables:

- `users`: operator profile, Supabase Auth link, role, active flag.
- `customers`, `customer_addresses`: source-independent customer state.
- `orders`: WooCommerce, Wix, and manual orders with internal status, shipment status, Chatwoot refs, tags, notes, courier, AWB, and package data.
- `order_items`: product lines, variants, SKU, quantity, price, HSN, tax metadata.
- `shipments`: courier booking state, AWB, package dimensions, label, carrier response.
- `courier_events`: normalized courier webhooks/polling events.
- `packing_checklists`: checklist history from the removed packing module; no longer read or written.
- `notes`: internal comments and customer/support notes.
- `status_history`: audit trail for status and field changes.
- `attachments`: Supabase Storage object refs for labels, invoices, packing photos, bike photos.
- `integrations`: provider configs/status.
- `integration_errors`: visible sync/webhook/API failures.
- `courier_accounts`: courier account and pickup configuration.
- `support_tickets`, `support_ticket_events`: technical issues with their replacement and return, plus notes, calls and history. Readable only by the Ops server.

RLS is enabled on CRM tables. `authenticated` receives explicit grants because new Supabase projects may not expose public tables to the Data API automatically. The app uses server-side service role access for API routes; browser access should use Supabase Auth sessions with `AUTH_REQUIRED=true`.

## API Structure

CRM API routes:

- `GET /api/crm/orders`
- `POST /api/crm/orders`
- `GET /api/crm/orders/:id`
- `PATCH /api/crm/orders/:id`
- `POST /api/crm/orders/:id/shipment`
- `POST /api/crm/tickets`
- `PATCH /api/crm/tickets/:id`
- `POST /api/crm/tickets/:id/notes`
- `POST /api/integrations/chatwoot/tickets` (bot service only, `Authorization: Bearer OPS_TICKET_INTAKE_SECRET`)

Integration-ready routes:

- `POST /api/integrations/wix/sync`
- `POST /api/webhooks/couriers/:courier`

## Frontend Structure

Pages:

- `/`: dashboard
- `/orders`: all orders through stable 50-row pagination, search and source/status filters, products and payment/fulfillment/shipment details, full shipping and billing addresses, buyer GSTIN/tax ID, recorded tax and item HSN, invoice links, manual creation. Missing source fields are explicitly marked as not provided. Operator-edited fields take precedence over raw source fallbacks.
- `/orders/[id]`: editable order, timeline, shipment, Chatwoot actions
- `/shipments`: shipment booking queue
- `/tickets`, `/tickets/new`, `/tickets/[id]`: technical issues, replacements and returns. When a ticket's AWB belongs to a shipment in Ops, its status follows the courier. A ticket cannot close while a replacement or return is still pending or booked, or without a cause and fix.
- `/pickup`: booked outbound shipments awaiting pickup; Mark picked up records collection and fulfillment in Ops. Nothing is sent to Wix.
- `/integration-errors`: failed sync/webhook/API page
- `/settings`: roles, courier, auth, integration readiness
- `/login`: Supabase email/password sign-in

Components:

- `AppShell`
- `OrderTable`
- `OrderFilters`
- `OrderDetailForm`
- `ShipmentForm`
- `ManualOrderForm`
- `StatusPill`

## Integration Architecture

All integrations normalize external state into Supabase first. The UI reads Supabase, not WooCommerce, Wix, Chatwoot, or courier dashboards.

Wix:

- Pull paid orders and upsert `customers`, `customer_addresses`, `orders`, `order_items`.
- Preserve `wix_order_id`, `external_order_id`, raw payload versions, fulfillment status.
- The Wix store is closed. Old orders stay in Ops and nothing is written back to Wix.
- Store failures in `integration_errors`.

Couriers:

- Adapter boundary: Delhivery, FedEx, Shree Maruti.
- Booking validates phone, pincode, address line, product value, weight, dimensions.
- Booking stores AWB, tracking URL, label, invoice URL, pickup date, carrier response.
- Webhooks/polling write `courier_events` and update shipment/order statuses.

Chatwoot:

- CRM stores contact/conversation IDs and last communication metadata.
- Operators open Chatwoot externally.

## Operator Workflow

1. New orders arrive from WooCommerce/Wix/manual creation.
2. Operator verifies customer, address, bike, product variant, payment, and duplicate risk.
3. Order appears under Book shipments as Ready to book (stored as `awaiting_packing`).
4. Operations books courier shipment or manually adds AWB.
5. Pickup queue tracks ready, pending, failed pickup, and manual override cases.
6. Courier webhooks/polling update in-transit, OFD, delivered, failed, RTO, lost/damaged.
7. Delivery moves the order to Delivered.
8. Completed orders retain timeline, notes, attachments, courier events, and support history.

## Setup

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

Apply Supabase schema:

```bash
supabase db push
psql "$SUPABASE_DB_URL" -f supabase/seed.sql
```

Required production env:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `AUTH_REQUIRED=true`
- `CHATWOOT_BASE_URL`
- `CHATWOOT_ACCOUNT_ID`
- `CHATWOOT_API_TOKEN` for contact and conversation management
- `CHATWOOT_BOT_ACCESS_TOKEN` for Rocker AgentBot outgoing messages
- `CHATWOOT_BOT_ID` for assigning order conversations to Rocker
- WooCommerce, Wix, Delhivery, FedEx, Shree Maruti credentials as needed.

Order confirmations, shipment and delivery updates, tracking messages, and
abandoned cart messages require both Rocker bot settings. The sender will not
fall back to the human Chatwoot account if either setting is missing or bot
assignment fails. Set these values in the shared production environment before
merging a release that uses them.

## Deployment

1. Create Supabase project and run migrations.
2. Create Supabase Auth users for operators.
3. Insert matching rows in `users` with `auth_user_id` and role.
4. Create `crm-attachments` storage bucket using migration.
5. Add env vars in Vercel.
6. Deploy with Vercel using `npm run build`.
7. Configure order sync cron or scheduled Vercel function.
8. Configure courier webhook URLs to `/api/webhooks/couriers/:courier`.

## Tickets setup

1. Back up the database, then apply `supabase/migrations/20261231090000_support_tickets.sql` before merging the release.
2. To bring in the old returns sheet, save it as tab-separated text outside the repository. Run `node --env-file=<env> scripts/import-returns-sheet.js <file>` to preview, then add `--apply`. Rows already imported are skipped.

## Roadmap

- Add signed Supabase Storage upload widgets.
- Add role-aware server-side guards inside CRM API routes.
- Add Vercel Cron for courier polling and follow-up task creation.
- Add bulk order import reconciliation screen.
- Add SLA alerts for stuck statuses.
- Add analytics exports for shipment cost and courier SLA.

## Automatic tickets from Chatwoot

The bot service checks customer messages from every inbox its account webhook covers and sends technical issues to Ops. Ops then:

- joins the customer's open ticket, reopens one closed in the last 14 days for the same issue type, or creates a new one;
- links the paid order by the number the customer gave, otherwise their newest paid order;
- marks the ticket **Needs checking** when the chat cannot be matched to a paid order;
- sets the priority from the issue type, and never lowers it.

Agents can add the `technical-issue` label in Chatwoot to raise a ticket by hand; the automation run picks it up. Set a wrong ticket to **Not an issue**.

To switch it on: apply the tickets migration, set the same `OPS_TICKET_INTAKE_SECRET` in Ops and the bot, then set `OPS_BASE_URL` and `TICKET_DETECTION_ENABLED=true` in the bot.
