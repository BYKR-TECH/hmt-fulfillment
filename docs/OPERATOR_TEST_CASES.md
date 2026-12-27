# Operator Test Cases

## Stage Option Coverage

These options must be visible on the order detail page, saved without changing spelling, and reflected in filters or queues where applicable.

### Order Status

1. `new`: order appears in New orders and can be packed after payment is confirmed.
2. `not_paid`: order is excluded from packing and shipment booking queues.
3. `details_verified`: operator can save verification completion and filter by Details verified.
4. `awaiting_packing`: paid order appears in packing queue.
5. `packed`: order is eligible for shipment booking.
6. `shipment_booked`: order shows courier/AWB/tracking actions.
7. `pickup_pending`: order appears in pickup pending workflow.
8. `in_transit`: order is excluded from packing and pickup-ready actions.
9. `delivered`: order shows as Delivered; orders still stored as `installation_pending` or `feedback_pending` also show here.
10. `issue_reported`: order appears as an open issue.
11. `completed`: order leaves active operational queues.
12. `fulfilled_no_tracking`: order is treated as fulfilled outside tracked courier flow.
13. `cancelled`: order is excluded from active operational queues.
14. `rto`: order appears in RTO reporting.
15. `warranty_case`: order appears in issue/warranty workflow.

### Shipment Status

1. `not_booked`: no AWB required; order remains bookable when paid and active.
2. `booked`: AWB/tracking are shown and packing is no longer required.
3. `shipment_booked`: CRM booking state is visible in order table and detail.
4. `pickup_pending`: order appears in pickup queue.
5. `picked_up`: order leaves pickup-pending queue.
6. `in_transit`: order appears as in transit.
7. `in-transit`: legacy courier spelling is accepted and displayed.
8. `out_for_delivery`: order is not treated as delivered yet.
9. `delivered`: order moves to Delivered.
10. `failed_delivery`: issue/follow-up is flagged.
11. `rto_initiated`: RTO state is visible.
12. `rto_delivered`: RTO closure state is visible.
13. `lost_damaged`: issue escalation is visible.
14. `pending-international`: international booking is queued without domestic AWB creation.

### Payment, Courier, And Booking Options

1. Payment statuses `PAID` and `APPROVED` allow packing/shipment workflows.
2. Payment statuses `NOT_PAID`, `PENDING`, `CANCELED`, `PARTIALLY_REFUNDED`, and `FULLY_REFUNDED` keep orders out of the paid packing list unless manually overridden.
3. Courier options present: Delhivery, FedEx, Shree Maruti, Shiprocket, DTDC, USPS, Aramex, UniUni, Wix, Manual.
4. Delhivery direct booking services present: Express, Surface, Reverse pickup, International DLV Saver, International Deferred Express.
5. FedEx and Shree Maruti are selectable for manual AWB storage; direct API booking must show a clear not-configured message until adapters are implemented.
6. Manual AWB save works for store pickup, customer pickup, local delivery, and any courier fulfilled outside the CRM.

## Order Flow

1. New Wix order is imported correctly: paid Wix order creates customer, address, order, items, timeline, and verify-order task.
2. Operator manually edits order details: customer, address, bike model, product variant, statuses, tags, and notes save and create `status_history`.
3. Duplicate order is detected: same phone/email, address, product, date, or external order ID blocks manual creation and shows suspected order.
4. Manual order is created: operator enters all required fields and order appears in New orders.

## Shipment Flow

1. Shipment can be booked via Delhivery: valid order stores courier, AWB, tracking URL, label, carrier response, and status.
2. FedEx direct booking option is handled honestly: until the FedEx adapter is configured, operator sees a not-configured message and can save a manual FedEx AWB.
3. Shree Maruti direct booking option is handled honestly: until the Shree Maruti adapter is configured, operator sees a not-configured message and can save a manual Shree Maruti AWB.
4. Shipment cannot be booked with missing address: validation lists missing address line.
5. AWB and tracking link are stored correctly: order row and detail page show AWB/tracking.
6. Label can be downloaded: label URL opens from order detail when present.
7. Operator can manually enter AWB: manual AWB updates shipment/order state without courier API dependency.

## Packing Flow

1. Operator completes packing checklist: all required kit items can be marked packed.
2. Packing photo can be uploaded: Supabase Storage URL is saved as attachment/packing photo.
3. Order moves to Packed: all checklist items complete updates internal status.
4. Order moves to Ready for Pickup: packed order can be moved into pickup queue after shipment booking.

## Tracking Flow

1. Courier webhook updates shipment status: webhook creates `courier_events`, updates `shipments`, and updates order status.
2. Delivered order automatically moves to Delivered: delivered webhook changes internal status.
3. Failed delivery is flagged: status appears in dashboard and task is created.
4. RTO order is flagged: RTO status appears in RTO filter and timeline.

## Support Flow

1. Operator can open Chatwoot conversation: existing conversation ID opens external Chatwoot URL.

## Permissions

1. Packing operator cannot edit payment/order value: direct Supabase RLS denies order value updates for packing role.
2. Support operator cannot book shipment: RLS/API guard denies shipment mutation for support role.
3. Admin can edit all fields: admin can update orders, users, integrations, shipments, and notes.

## Edge Cases

1. Courier API is down: shipment booking failure creates `integration_errors` and order remains manually bookable.
2. Wix order has missing customer phone: order imports but validation blocks shipment booking until corrected.
3. Same customer places two orders: duplicate detection allows genuinely different product/date combinations.
4. Order is cancelled after shipment booked: order status becomes cancelled and cancellation audit is retained.

## Booked shipments awaiting pickup

1. Book an outbound shipment (Delhivery, FedEx, or manual carrier) with an AWB. It appears in **Awaiting Pickup**, with a **Mark picked up** button. Booking itself must not fulfill Wix.
2. After courier collection, select **Mark picked up**. The shipment moves to **Already picked up** and a linked Wix order receives fulfillment and tracking.
3. If Wix fulfillment fails or is disabled, pickup remains recorded. Under **Already picked up**, use **Mark fulfilled on Wix** after fixing the problem. A retry must not move an in-transit or delivered shipment back to picked up.
4. Orders without a Wix link can be marked picked up without sending anything to Wix.
5. Reverse shipments, incomplete bookings, cancelled shipments, and shipments without an AWB must not appear in the awaiting queue. Carrier tracking updates must never create Wix fulfillments automatically.
