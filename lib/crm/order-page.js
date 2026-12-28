// Pure helpers for the order detail page. Kept free of data access so the
// "what happens next" rules can be tested directly.

const PAID = new Set(['paid', 'approved']);
const CLOSED = new Set(['delivered', 'completed', 'fulfilled', 'fulfilled_no_tracking']);
const TO_PACK = new Set(['new', 'awaiting_packing']);
const MOVING = new Set(['in_transit', 'out_for_delivery']);
const PROBLEM = new Set(['failed_delivery', 'rto', 'rto_initiated', 'rto_delivered', 'lost_damaged', 'issue_reported', 'warranty_case']);
const INACTIVE_SHIPMENT = new Set(['cancelled', 'canceled', 'returned', 'failed']);

function key(value) {
  return String(value || '').trim().toLowerCase().replaceAll('-', '_').replaceAll(' ', '_');
}

export function isPaidOrder(order = {}) {
  return PAID.has(key(order.payment_status));
}

export function activeOutboundShipment(shipments = []) {
  return shipments.find(shipment => {
    const status = key(shipment.status);
    return shipment.direction !== 'reverse'
      && Boolean(shipment.waybill || shipment.awb_number)
      && !INACTIVE_SHIPMENT.has(status)
      && !status.startsWith('rto');
  }) || null;
}

export function nextOrderStep({ order, shipments = [] }) {
  const status = key(order.internal_status);
  const booked = Boolean(activeOutboundShipment(shipments) || (!shipments.length && order.awb_number));

  if (['cancelled', 'canceled', 'merged'].includes(status)) {
    return { tone: 'neutral', title: 'This order is cancelled', detail: 'Nothing more to do here.' };
  }
  if (status === 'replacement_required') {
    return { tone: 'danger', title: 'Replacement shipment required', detail: 'The outbound shipment is returning to sender and the customer still needs delivery. Confirm the address, then book the replacement.', href: '#booking', action: 'Book replacement' };
  }
  if (PROBLEM.has(status)) {
    return { tone: 'danger', title: 'This order needs attention', detail: 'Review the shipment, contact the customer, then update the status.', href: '#shipping', action: 'Review shipment' };
  }
  if (CLOSED.has(status)) {
    return { tone: 'ok', title: 'No action needed', detail: 'This order has been closed out.' };
  }
  if (!isPaidOrder(order)) {
    return { tone: 'warn', title: 'Payment not confirmed', detail: 'Packing and booking open once the order is paid.', href: '#payment', action: 'Check payment' };
  }
  if (TO_PACK.has(status)) {
    return { tone: 'warn', title: 'Pack this order', detail: 'Check the items, then tick off the packing list and save.', href: '#packing', action: 'Start packing' };
  }
  if (MOVING.has(status)) {
    return { tone: 'info', title: 'On its way to the customer', detail: 'Tracking updates automatically.', href: '#shipping', action: 'View shipment' };
  }
  if (!booked) {
    return { tone: 'warn', title: 'Book the shipment', detail: 'Check the delivery address, then choose a courier.', href: '#booking', action: 'Book shipment' };
  }
  return { tone: 'info', title: 'Waiting for courier pickup', detail: 'Print the label and hand the package to the courier.', href: '#shipping', action: 'View shipment' };
}

// Only claim an order value was paid when the payment status says so.
export function paidAmount(order, payment) {
  if (Number(payment?.paid_amount) > 0) return Number(payment.paid_amount);
  return isPaidOrder({ payment_status: payment?.payment_status || order.payment_status }) ? order.order_value : null;
}

function parseAudit(value) {
  if (typeof value !== 'string' || !value.startsWith('{')) return null;
  try { return JSON.parse(value); } catch { return null; }
}

function words(value) {
  return value === null || value === undefined || value === '' ? 'empty' : String(value).replaceAll('_', ' ');
}

// Order edits are audited as JSON snapshots; show the fields that changed.
export function historyChange(oldValue, newValue) {
  const next = parseAudit(newValue);
  if (next) {
    const previous = parseAudit(oldValue) || {};
    return Object.entries(next)
      .filter(([field, value]) => String(value ?? '') !== String(previous[field] ?? ''))
      .map(([field, value]) => `${field === 'awb_number' ? 'AWB' : field.replaceAll('_', ' ')}: ${field === 'awb_number' ? `${previous[field] || 'empty'} → ${value || 'empty'}` : `${words(previous[field])} → ${words(value)}`}`)
      .join(', ');
  }
  return oldValue && newValue ? `${words(oldValue)} → ${words(newValue)}` : '';
}
