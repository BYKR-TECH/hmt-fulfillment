-- Kept after the existing foundation migration so fresh databases apply in order.
alter table public.dropship_orders add column source_ops_order_id uuid unique references public.orders(id);
alter table public.dropship_orders add column source_order_number text;
alter table public.dropship_orders add column reconciliation jsonb not null default '{}';
alter table public.dropship_orders drop constraint dropship_orders_shipment_status_check;
alter table public.dropship_orders add constraint dropship_orders_shipment_status_check check (shipment_status in ('unshipped','shipped','delivered','cancelled','unknown'));
