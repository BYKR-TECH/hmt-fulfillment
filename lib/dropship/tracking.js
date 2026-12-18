import { carrierTrackingUrl } from '../tracking-redirect.js';
/** Serialize only dealer-facing fields from an already ownership-scoped Ops lookup. */
export function dealerTracking(order, ops, shipments = []) {
 const history = shipments.map(s => ({ awb: s.waybill || null, courier: s.courier_code || null, status: s.status || 'unknown', updated_at: s.updated_at || null, tracking_url: s.waybill ? carrierTrackingUrl(s.courier_code, s.waybill) : null }));
 const active = history.filter(s => s.awb && !['cancelled','canceled','failed'].includes(s.status));
 const latest = active[0];
 return { ...order, order_status: ops?.status || order.reconciliation?.source_woo_status || 'placed', tracking_number: latest?.awb || order.tracking_number || null, courier: latest?.courier || order.courier || null, carrier_status: latest?.status || ops?.shipment_status || order.shipment_status, tracking_url: latest?.tracking_url || (order.tracking_number ? carrierTrackingUrl(order.courier, order.tracking_number) : null), shipment_history: history };
}
