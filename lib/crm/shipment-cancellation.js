import { canCancelShiprocket, shiprocketOrderId } from './shiprocket-cancellation.js';

// Carrier cancellation changes the shipment lifecycle, not the source order.
export function orderStatusAfterShipmentCancellation(order = {}, shipment = {}) {
  if (['cancelled', 'canceled'].includes(String(order.status || '').toLowerCase())) return 'cancelled';
  if (shipment.direction === 'reverse') return order.internal_status;
  if (!['paid', 'approved'].includes(String(order.payment_status || '').toLowerCase())) return 'not_paid';
  return 'awaiting_packing';
}

// 'carrier': Ops cancels with the courier. 'ops': the courier cannot be asked
// (no integration, or FedEx already has the package), so only our record changes.
export function shipmentCancellationMode(shipment = {}) {
  const status = String(shipment.status || '').toLowerCase().replaceAll('-', '_');
  if (!shipment.waybill || /^(rto|returned|delivered|cancell?ed)/.test(status)) return null;
  const courier = String(shipment.courier_code || '').toLowerCase();
  if (courier === 'delhivery') return 'carrier';
  if (courier === 'fedex') return ['booked', 'shipment_booked', 'awb_assigned', 'pickup_pending'].includes(status) ? 'carrier' : 'ops';
  if (courier === 'shiprocket' && shiprocketOrderId(shipment)) return canCancelShiprocket(shipment) ? 'carrier' : null;
  return 'ops';
}

export function shipmentCancellationPrompt(shipment, mode = shipmentCancellationMode(shipment)) {
  const label = `${shipment.courier_code || 'courier'} shipment ${shipment.waybill || shipment.order_number}`;
  return mode === 'ops'
    ? `Mark ${label} as cancelled in Ops only?\n\nThis does NOT cancel it with the courier. Cancel it on the courier's website too, or it may still be shipped and billed. This cannot be undone in Ops.`
    : `Cancel ${label} with the courier? This cannot be undone.`;
}

// Another outbound package still carries this order, so it must not be repacked.
export function remainingActiveShipment(shipments = [], cancelledId) {
  return shipments
    .filter(leg => leg.id !== cancelledId && leg.direction !== 'reverse' && leg.waybill
      && !/^(rto|returned|cancell?ed|failed)/.test(String(leg.status || '').toLowerCase()))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0] || null;
}
