export const ORDER_STATUSES = [
  'replacement_required',
  'new',
  'not_paid',
  'details_verified',
  'awaiting_packing',
  'packed',
  'shipment_booked',
  'pickup_pending',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'issue_reported',
  'completed',
  'fulfilled',
  'fulfilled_no_tracking',
  'failed_delivery',
  'rto_initiated',
  'rto_delivered',
  'lost_damaged',
  'pending_international',
  'cancelled',
  'rto',
  'warranty_case'
];

export const TERMINAL_ORDER_STATUSES = new Set([
  'cancelled',
  'not_paid',
  'fulfilled',
  'fulfilled_no_tracking',
  'completed'
]);

export function isValidOrderStatus(status) {
  return ORDER_STATUSES.includes(String(status || ''));
}

export function isTerminalOrderStatus(status) {
  return TERMINAL_ORDER_STATUSES.has(String(status || '').trim().toLowerCase().replaceAll('-', '_').replaceAll(' ', '_'));
}

export const SHIPMENT_STATUSES = [
  'not_booked',
  'booked',
  'shipment_booked',
  'pickup_pending',
  'picked_up',
  'in_transit',
  'in-transit',
  'out_for_delivery',
  'delivered',
  'failed_delivery',
  'rto_initiated',
  'rto_delivered',
  'lost_damaged',
  'pending-international'
];

export const DELIVERY_METHODS = [
  'unknown',
  'porter',
  'hand_off',
  'install_at_hsr',
  'install_at_cv_raman',
  'courier'
];

export const COURIERS = [
  'delhivery',
  'fedex',
  'shree_maruti',
  'shiprocket',
  'dtdc',
  'usps',
  'aramex',
  'uniuni',
  'wix',
  'manual'
];

export const BOOKING_COURIERS = [
  { code: 'shiprocket', name: 'Shiprocket', enabled: true, services: [{ code: 'shiprocket_forward', name: 'Choose courier from estimates' }, { code: 'shiprocket_return', name: 'Return pickup', reverse: true }] },
  {
    code: 'delhivery',
    name: 'Delhivery',
    enabled: true,
    services: [
      { code: 'express', name: 'Express', shippingMode: 'E' },
      { code: 'surface', name: 'Surface', shippingMode: 'S' },
      { code: 'reverse_pickup', name: 'Reverse pickup', shippingMode: 'E', reverse: true },
      { code: 'dlv_saver', name: 'International DLV Saver', internationalService: 'DLV Saver' },
      { code: 'deferred_express', name: 'International Deferred Express', internationalService: 'Deferred Express' }
    ]
  },
  { code: 'fedex', name: 'FedEx', enabled: true, services: [{ code: 'international_express', name: 'International Express' }] },
  { code: 'shree_maruti', name: 'Shree Maruti', enabled: false, services: [{ code: 'standard', name: 'Standard' }] }
];

export const PAYMENT_STATUSES = [
  'PAID',
  'APPROVED',
  'NOT_PAID',
  'PENDING',
  'CANCELED',
  'PARTIALLY_REFUNDED',
  'FULLY_REFUNDED'
];

export const ROLES = ['admin', 'operations_manager', 'packing_operator', 'support_operator', 'viewer'];

// 'packed' only remains for orders packed before the packing module was removed.
export function selectableOrderStatuses(current) {
  return ORDER_STATUSES.filter(status => status !== 'packed' || status === current);
}

// 'awaiting_packing' is the stored status of a paid order that has no shipment yet.
export const STATUS_FILTERS = [
  ['replacement_required', 'Replacement required'],
  ['new', 'New orders'],
  ['not_paid', 'Not paid'],
  ['details_verified', 'Details verified'],
  ['awaiting_packing', 'Ready to book'],
  ['packed', 'Packed'],
  ['shipment_booked', 'Shipment booked'],
  ['pickup_pending', 'Pickup pending'],
  ['in_transit', 'In transit'],
  ['out_for_delivery', 'Out for delivery'],
  ['delivered', 'Delivered'],
  ['issue_reported', 'Issue reported'],
  ['completed', 'Completed'],
  ['fulfilled', 'Fulfilled'],
  ['fulfilled_no_tracking', 'Fulfilled no tracking'],
  ['failed_delivery', 'Failed delivery'],
  ['rto_initiated', 'RTO initiated'],
  ['rto_delivered', 'RTO delivered'],
  ['lost_damaged', 'Lost / damaged'],
  ['pending_international', 'Pending international'],
  ['cancelled', 'Cancelled'],
  ['rto', 'RTO'],
  ['warranty_case', 'Warranty cases']
];
