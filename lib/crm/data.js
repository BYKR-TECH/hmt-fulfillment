import { orderDisplayDetails } from './order-display.js';
import { orderStatusAfterShipmentCancellation, remainingActiveShipment, shipmentCancellationMode } from './shipment-cancellation.js';
import { canCancelShiprocket, shiprocketOrderId } from './shiprocket-cancellation.js';
import { isAwaitingWarehousePickup, canConfirmPickup, hasCompletedPickup } from './pickup.js';
export { isAwaitingWarehousePickup } from './pickup.js';
import { createServiceClient } from '@/lib/supabase/server';
import { findMatchingShipment, isDuplicateShipmentError } from './shipment-dedup';
import { findOrderIdsMatchingQuery, matchesOpsSearch, shipmentSearchOrFilter } from './order-search';
import { validateShipmentPayload, normalizeManualAwb } from '@/src/shipmentValidation.js';
import { seedIntegrationErrors, seedOrders, seedPackingChecklist, seedTimeline } from './seed';
import {
  directCourierBookingDeniedReason,
  normalizeDirectBookingSource
} from './direct-courier-booking.js';
export {
  directCourierBookingDeniedReason,
  hasDirectCourierBookingIdentity,
  isDirectCourierBookableSource,
  normalizeDirectBookingSource
} from './direct-courier-booking.js';

export function normalizeStatusLabel(value = '') {
  return String(value || 'not_set').replaceAll('_', ' ').replaceAll('-', ' ');
}

function canonicalStatusKey(value = '') {
  const normalized = String(value || '').trim().toLowerCase().replaceAll(' ', '_').replaceAll('-', '_');
  if (normalized === 'canceled') return 'cancelled';
  return normalized;
}

export function formatCurrency(value, currency = 'INR') {
  if (value === null || value === undefined || value === '') return '-';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(Number(value));
}

export function shipmentFailureReason(shipment = {}) {
  const error = String(shipment.error || shipment.booking_error || shipment.label_error || '').trim();
  if (!error) return '';
  const pincode = error.match(/['"]?(\d{6})['"]?\s+is non serviceable pincode/i)?.[1];
  if (pincode) return `Pincode ${pincode} is not serviceable for this Delhivery shipment.`;
  const remarks = [...error.matchAll(/"remarks"\s*:\s*\[\s*"([^"]+)"/g)].map(match => match[1]);
  if (remarks.length) return remarks[0];
  return error
    .replace(/^Delhivery rejected shipment:\s*/i, '')
    .replace(/^Delhivery (create order|cancellation) failed(?:\s*\(\d+\))?:\s*/i, '')
    .slice(0, 420);
}

export function getSupabaseMode() {
  return Boolean(createServiceClient());
}

export async function listOrders(options = {}) {
  return (await loadOrders(options)).orders;
}

export async function listOrdersPage({ page = 1, pageSize = 50, ...filters } = {}) {
  page = Math.min(Math.max(Math.floor(Number(page)) || 1, 1), 100000);
  pageSize = Math.min(Math.max(Math.floor(Number(pageSize)) || 50, 1), 100);
  let result = await loadOrders({ ...filters, limit: pageSize, offset: (page - 1) * pageSize, withCount: true });
  const pageCount = Math.max(1, Math.ceil(result.total / pageSize));
  if (page > pageCount) {
    page = pageCount;
    result = await loadOrders({ ...filters, limit: pageSize, offset: (page - 1) * pageSize, withCount: true });
  }
  return { ...result, page, pageSize, pageCount };
}

async function loadOrders({ query = '', status = '', source = '', limit = 100, offset = 0, withCount = false, orderIds = null } = {}) {
  const supabase = createServiceClient();
  if (!supabase) {
    const all = filterSeedOrders({ query, status, source, limit: Infinity });
    return { orders: all.slice(offset, offset + limit), total: all.length };
  }

  // List pages never use the original Wix line-item payload. Omitting it avoids
  // returning a potentially large JSON document for every order.
  let request = supabase
    .from('orders')
    .select(`
      id, wix_order_id, external_order_id, order_number, source, status, payment_status, total_amount, currency,
      subtotal, shipping_amount, tax_amount, discount_amount, selected_shipping_title,
      fulfillment_status, wix_fulfillment_status, wix_fulfillment_id, wix_fulfillment_synced_at, wix_fulfillment_error,
      source_created_at, internal_status, shipment_status, installation_status, feedback_status,
      installation_method, install_location, garage_name, garage_contact_person, garage_phone, garage_email,
      garage_address, garage_city, garage_state, garage_pincode,
      bike_model, product_variant, quantity, assigned_operator, tags, notes, courier, awb_number,
      shipment_label_url, shipment_label_format, shipment_label_error,
      tracking_url, chatwoot_contact_id, chatwoot_conversation_id, last_communication_at, last_message_type,
      source_billing:raw_order->billing, source_shipping:raw_order->shipping,
      source_billing_info:raw_order->billingInfo, source_shipping_info:raw_order->shippingInfo,
      source_buyer_info:raw_order->buyerInfo, source_metadata:raw_order->meta_data,
      source_vat_id:raw_order->vatId, source_gstin:raw_order->gstin, source_tax_id:raw_order->tax_id,
      source_price_summary:raw_order->priceSummary, source_total_tax:raw_order->total_tax,
      order_items(id,sku,product_name,quantity,item_price,total_price,hsn_code,tax_info),
      customers(name,email,phone,tax_id,tax_id_type),
      shipping_address:customer_addresses!orders_shipping_address_id_fkey(name,phone,address_line1,address_line2,city,state,postal_code,country),
      billing_address:customer_addresses!orders_billing_address_id_fkey(name,phone,address_line1,address_line2,city,state,postal_code,country)
    `, withCount ? { count: 'exact' } : undefined)
    .neq('source', 'merged')
    .order('source_created_at', { ascending: false, nullsFirst: false })
    .order('id', { ascending: false })
    .range(offset, offset + limit - 1);

  if (status) request = request.eq('internal_status', status);
  if (source) request = request.eq('source', source);
  if (orderIds) request = request.in('id', orderIds);
  if (query) {
    const matchedIds = await findOrderIdsMatchingQuery(supabase, query, { all: withCount });
    if (!matchedIds.length) return { orders: [], total: 0 };
    // Keep broad searches below URL-size limits without dropping older matches.
    if (withCount && matchedIds.length > 200) {
      const all = [];
      for (let start = 0; start < matchedIds.length; start += 200) {
        const chunk = await loadOrders({ status, source, limit: 200, withCount: true, orderIds: matchedIds.slice(start, start + 200) });
        all.push(...chunk.orders);
      }
      all.sort((a, b) => (b.order_date ? Date.parse(b.order_date) : -Infinity) - (a.order_date ? Date.parse(a.order_date) : -Infinity) || String(b.id).localeCompare(String(a.id)));
      return { orders: all.slice(offset, offset + limit), total: all.length };
    }
    request = request.in('id', matchedIds);
  }

  const { data, error, count } = await request;
  if (error) {
    if (withCount) throw new Error(`Could not load orders: ${error.message}`);
    const legacyOrders = await listLegacyOrders(supabase, { query, status, source, limit });
    if (legacyOrders) return { orders: legacyOrders, total: legacyOrders.length };
    return { orders: [], total: 0 };
  }
  const shipmentByOrderId = await latestShipmentMapForOrders(supabase, data.map(order => order.id));
  return { orders: data.map(order => mapOrderRow(withLatestShipment(order, shipmentByOrderId.get(order.id)))), total: count ?? data.length };
}

// Shipment work needs a carrier-first view, rather than only the latest shipment
// folded into each order. Keep search/filtering in Postgres so large histories do
// not silently disappear in the UI.
export async function listShipments({ query = '', status = '', courier = '', limit = 200 } = {}) {
  const supabase = createServiceClient();
  if (!supabase) return [];

  let request = supabase
    .from('shipments')
    .select(`
      id, order_id, order_number, waybill, shipment_type, direction, flow,
      courier_code, service_code, courier_service_code, service_mode, status,
      error, label_error, label_url, tracking_url, weight_grams, length_cm,
      width_cm, height_cm, updated_at,
      orders(order_number, external_order_id, source, customers(name, phone))
    `)
    .order('updated_at', { ascending: false })
    .limit(Math.min(Math.max(Number(limit) || 200, 1), 500));

  if (status) request = request.eq('status', status);
  if (courier) request = request.eq('courier_code', courier);
  if (query) {
    const matchedIds = await findOrderIdsMatchingQuery(supabase, query);
    const orFilter = shipmentSearchOrFilter(query, matchedIds);
    if (orFilter) request = request.or(orFilter);
  }
  const { data, error } = await request;
  if (error) return [];
  return (data || []).map(shipment => ({
    ...shipment,
    order_number: shipment.order_number || shipment.orders?.order_number || shipment.orders?.external_order_id || '',
    source: shipment.orders?.source || '',
    customer_name: shipment.orders?.customers?.name || '',
    customer_phone: shipment.orders?.customers?.phone || ''
  }));
}

const PICKUP_REQUESTABLE_STATUSES = ['pending', 'booked', 'shipment_booked'];

export async function listDelhiveryPickupLocations() {
  const supabase = createServiceClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('shipments')
    .select('id, order_id, order_number, waybill, pickup_location, status, courier_code, weight_grams, updated_at, orders(order_number, external_order_id, customers(name, phone))')
    .eq('courier_code', 'delhivery')
    .in('status', PICKUP_REQUESTABLE_STATUSES)
    .not('waybill', 'is', null)
    .order('pickup_location', { ascending: true })
    .order('updated_at', { ascending: false });
  if (error) return [];

  const groups = new Map();
  for (const shipment of data || []) {
    const location = String(shipment.pickup_location || '').trim() || 'Unassigned pickup location';
    const group = groups.get(location) || { location, shipments: [] };
    group.shipments.push({
      ...shipment,
      order_number: shipment.order_number || shipment.orders?.order_number || shipment.orders?.external_order_id || '',
      customer_name: shipment.orders?.customers?.name || '',
      customer_phone: shipment.orders?.customers?.phone || ''
    });
    groups.set(location, group);
  }
  return [...groups.values()];
}

const PICKUP_COLLECTED_STATUSES = [
  'picked_up', 'picked-up', 'dispatched', 'in_transit', 'in-transit',
  'out_for_delivery', 'out-for-delivery', 'delivered'
];
const PICKUP_EXCEPTION_STATUSES = [
  'rto_in_transit', 'rto_initiated', 'rto_delivered',
  'failed', 'failed_delivery', 'pickup_error', 'cancelled', 'canceled', 'returned', 'rto'
];

/** @deprecated use getPickupWorkspace — kept for existing imports */
export async function getDelhiveryPickupWorkspace() {
  return getPickupWorkspace();
}

/**
 * Warehouse pickup queue across all carriers with an AWB.
 * Awaiting = successfully booked outbound shipment with an AWB, before collection.
 */
export async function getPickupWorkspace() {
  const supabase = createServiceClient();
  if (!supabase) return { needsPickup: [], pickedUp: [], exceptions: [], updatedAt: null, awaitingCount: 0 };
  const data = [];
  for (let offset = 0; ; offset += 1000) {
    const { data: batch, error } = await supabase
      .from('shipments')
      .select(`
        id, order_id, order_number, waybill, pickup_location, status, courier_code,
        weight_grams, updated_at, created_at, error, direction, request_payload,
        orders(
          order_number, external_order_id, tracking_url, shipment_booked_at, wix_order_id,
          fulfillment_status, wix_fulfillment_status, wix_fulfillment_id,
          customers(name, phone)
        )
      `)
      .not('waybill', 'is', null)
      .order('updated_at', { ascending: false })
      .order('id', { ascending: true })
      .range(offset, offset + 999);
    if (error) throw new Error(`Could not load booked shipments: ${error.message}`);
    data.push(...(batch || []));
    if (!batch || batch.length < 1000) break;
  }

  const firstOutboundByOrder = new Map();
  for (const shipment of [...data].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))) {
    if (shipment.direction !== 'reverse' && String(shipment.waybill || '').trim() && !firstOutboundByOrder.has(shipment.order_id)) {
      firstOutboundByOrder.set(shipment.order_id, String(shipment.waybill).replaceAll(' ', ''));
    }
  }
  const now = Date.now();
  const normalized = (data || [])
    .filter(shipment => shipment.direction !== 'reverse' && String(shipment.waybill || '').trim())
    .map(shipment => {
      const status_key = String(shipment.status || '').toLowerCase().replaceAll('_', '-');
      const bookedAt = shipment.orders?.shipment_booked_at || shipment.created_at || shipment.updated_at || null;
      const bookedMs = bookedAt ? Date.parse(bookedAt) : NaN;
      const daysWaiting = Number.isFinite(bookedMs) ? Math.max(0, Math.floor((now - bookedMs) / 86_400_000)) : null;
      const carrier = String(shipment.courier_code || 'unknown').trim().toLowerCase() || 'unknown';
      const trackingUrl = trackingUrlFor(carrier, shipment.waybill);
      return {
        ...shipment,
        courier_code: carrier,
        order_number: shipment.order_number || shipment.orders?.order_number || shipment.orders?.external_order_id || '',
        customer_name: shipment.orders?.customers?.name || '',
        customer_phone: shipment.orders?.customers?.phone || '',
        status_key,
        is_additional_outbound: firstOutboundByOrder.get(shipment.order_id) !== String(shipment.waybill).replaceAll(' ', ''),
        booked_at: bookedAt,
        days_waiting: daysWaiting,
        tracking_url: trackingUrl,
        wix_fulfillment_status: shipment.orders?.wix_fulfillment_status || '',
        fulfillment_status: shipment.orders?.fulfillment_status || '',
        wix_fulfillment_id: shipment.orders?.wix_fulfillment_id || ''
      };
    });

  const awaiting = normalized.filter(shipment =>
    isAwaitingWarehousePickup(shipment) &&
    !hasCompletedPickup(shipment) &&
    !isCompletedWixImport(shipment)
  );
  const exceptionKeys = new Set(PICKUP_EXCEPTION_STATUSES.map(value => String(value).toLowerCase().replaceAll('_', '-')));
  return {
    needsPickup: groupPickupShipments(awaiting),
    pickedUp: normalized.filter(hasCompletedPickup),
    exceptions: normalized.filter(shipment => exceptionKeys.has(shipment.status_key)),
    updatedAt: normalized.reduce((latest, shipment) => !latest || shipment.updated_at > latest ? shipment.updated_at : latest, null),
    awaitingCount: awaiting.length
  };
}

function isCompletedWixImport(shipment) {
  if (shipment.request_payload?.source !== 'wix-fulfillment') return false;
  const fulfillment = String(shipment.fulfillment_status || '').trim().toUpperCase();
  const wixStatus = String(shipment.wix_fulfillment_status || '').trim().toLowerCase();
  return fulfillment === 'FULFILLED' || wixStatus === 'fulfilled' || wixStatus === 'synced';
}

function groupPickupShipments(shipments) {
  const groups = new Map();
  for (const shipment of shipments) {
    const location = String(shipment.pickup_location || '').trim() || 'Unassigned pickup location';
    const carrier = String(shipment.courier_code || 'unknown').trim().toLowerCase() || 'unknown';
    const key = `${location}:::${carrier}`;
    const group = groups.get(key) || {
      key,
      location,
      carrier,
      shipments: [],
      requestableCount: 0,
      requestedCount: 0
    };
    group.shipments.push(shipment);
    if (carrier === 'delhivery' && ['pending', 'booked', 'shipment-booked'].includes(shipment.status_key)) {
      group.requestableCount += 1;
    }
    if (carrier === 'delhivery' && shipment.status_key === 'pickup-pending') {
      group.requestedCount += 1;
    }
    groups.set(key, group);
  }
  return [...groups.values()].sort((left, right) => {
    const byLocation = left.location.localeCompare(right.location);
    if (byLocation) return byLocation;
    return left.carrier.localeCompare(right.carrier);
  });
}

export async function markShipmentPickedUp(orderId, shipmentId) {
  const supabase = createServiceClient();
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const { data: shipment, error } = await supabase
    .from('shipments')
    .select('*')
    .eq('id', shipmentId)
    .eq('order_id', orderId)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!shipment) return { ok: false, error: 'Shipment not found.' };
  if (!canConfirmPickup(shipment)) return { ok: false, error: 'An active booked outbound shipment with an AWB is required.' };

  const now = new Date().toISOString();
  const { data: updated, error: updateError } = await supabase
    .from('shipments')
    .update({ status: isAwaitingWarehousePickup(shipment) ? 'picked-up' : shipment.status, updated_at: now })
    .eq('id', shipment.id)
    .select()
    .single();
  if (updateError) return { ok: false, error: updateError.message };

  const summary = await updateOrderShipmentSummary(supabase, orderId, {
    shipment_status: updated.status,
    updated_at: now
  });
  if (summary.error) return { ok: false, shipment: updated, error: summary.error.message };

  const { findOrderById } = await import('@/src/store.js');
  const order = await findOrderById(orderId);
  if (!order) return { ok: false, shipment: updated, error: 'Pickup recorded, but order could not be loaded. Please retry.' };

  const { getConfig } = await import('@/src/config.js');
  const { getCrmSettings } = await import('./data-settings');
  const { applyCrmSettingsToConfig } = await import('./settings');
  const { fulfillShipmentChannelsOnPickup } = await import('@/src/shipmentChannelFulfillment.js');
  const config = applyCrmSettingsToConfig(getConfig(), await getCrmSettings());

  if (order.wix_order_id && !config.wix.fulfillmentSyncEnabled) {
    return {
      ok: false,
      shipment: updated,
      error: 'Pickup recorded. Enable Wix fulfillment in settings, then retry Wix fulfillment below.'
    };
  }

  const channelResult = await fulfillShipmentChannelsOnPickup(order, updated, config, { softFailWix: false });
  const wooWriteback = channelResult.woo;

  let wixSync = null;
  if (order.wix_order_id) {
    wixSync = await findOrderById(orderId);
    const skippedAlready = channelResult.wix?.skipped && channelResult.wix?.reason === 'already-fulfilled';
    if (!skippedAlready && wixSync?.wix_fulfillment_status !== 'fulfilled') {
      return {
        ok: false,
        shipment: updated,
        wix_sync: wixSync,
        woo_writeback: wooWriteback,
        error: `Pickup recorded, but Wix fulfillment failed: ${wixSync?.wix_fulfillment_error || channelResult.wix?.error || 'Please retry Wix fulfillment below.'}`
      };
    }
  }

  let whatsapp = null;
  try {
    const { sendPickupConfirmationOnce } = await import('./whatsapp-notifications.js');
    whatsapp = await sendPickupConfirmationOnce(order, updated, { config, db: supabase, trigger: 'operator-pickup' });
  } catch (error) {
    whatsapp = { status: 'failed', error: error.message };
  }
  const message = order.wix_order_id
    ? 'Picked up. Wix fulfilled and tracking sent.'
    : isWooishMessage(order, wooWriteback)
      ? 'Shipment marked picked up. WooCommerce tracking meta updated.'
      : 'Shipment marked picked up.';

  return {
    ok: true,
    shipment: updated,
    wix_sync: wixSync,
    whatsapp,
    woo_writeback: wooWriteback,
    message
  };
}

function isWooishMessage(order, wooWriteback) {
  return Boolean(order?.source === 'woocommerce' || order?.woo_order_id) && wooWriteback?.ok === true;
}

export async function createDelhiveryLocationPickupRequest(input = {}) {
  const supabase = createServiceClient();
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const pickupLocation = String(input.pickup_location || '').trim();
  if (!pickupLocation || pickupLocation === 'Unassigned pickup location') {
    return { ok: false, error: 'Each shipment must have a pickup location before a pickup request can be raised.' };
  }
  const { data: shipments, error } = await supabase
    .from('shipments')
    .select('id, order_id, carrier_response')
    .eq('courier_code', 'delhivery')
    .eq('pickup_location', pickupLocation)
    .in('status', PICKUP_REQUESTABLE_STATUSES)
    .not('waybill', 'is', null);
  if (error) return { ok: false, error: error.message };
  if (!shipments?.length) return { ok: false, error: 'There are no requestable Delhivery shipments at this pickup location.' };

  try {
    const { getConfig } = await import('@/src/config.js');
    const { createDelhiveryPickupRequest } = await import('@/src/delhivery.js');
    const pickup = await createDelhiveryPickupRequest({
      pickupLocation,
      pickupDate: input.pickup_date,
      pickupTime: input.pickup_time,
      expectedPackageCount: shipments.length
    }, getConfig());
    const now = new Date().toISOString();
    const pickupRequest = { requested_at: now, response: pickup, package_count: shipments.length };
    const { error: updateError } = await supabase
      .from('shipments')
      .update({ status: 'pickup_pending', carrier_response: null, updated_at: now })
      .in('id', shipments.map(shipment => shipment.id));
    if (updateError) return { ok: false, error: updateError.message };
    await Promise.all(shipments.map(shipment => supabase
      .from('shipments')
      .update({ carrier_response: { ...(shipment.carrier_response || {}), pickup_request: pickupRequest } })
      .eq('id', shipment.id)));
    await Promise.all(shipments.map(shipment => updateOrderShipmentSummary(supabase, shipment.order_id, {
      shipment_status: 'pickup_pending', updated_at: now
    })));
    return { ok: true, pickup, shipment_count: shipments.length, message: `Pickup request raised for ${shipments.length} shipment${shipments.length === 1 ? '' : 's'} at ${pickupLocation}.` };
  } catch (error) {
    return { ok: false, error: error.message || 'Delhivery pickup request failed.' };
  }
}

export async function getOrder(id, resolveMerged = true) {
  const supabase = createServiceClient();
  if (!supabase) return getSeedOrder(id);

  const { data, error } = await supabase
    .from('orders')
    .select(`
      *,
      customers(*),
      shipping_address:customer_addresses!orders_shipping_address_id_fkey(*),
      billing_address:customer_addresses!orders_billing_address_id_fkey(*),
      order_items(*),
      payment_refs(*),
      shipments(*),
      packing_checklists(*),
      installation_records:installation_status(*),
      feedback(*),
      notes(*),
      status_history(*)
    `)
    .eq('id', id)
    .single();

  if (error) return getLegacyOrder(supabase, id);
  if (data.source === 'merged') {
    if (!resolveMerged || !data.external_order_id || data.external_order_id === id) return null;
    return getOrder(data.external_order_id, false);
  }
  return mapOrderDetail(data);
}

export async function listIntegrationErrors() {
  const supabase = createServiceClient();
  if (!supabase) return seedIntegrationErrors;

  const { data, error } = await supabase
    .from('integration_errors')
    .select('*')
    .order('occurred_at', { ascending: false })
    .limit(200);
  if (error) return seedIntegrationErrors;
  return data;
}

export async function getDashboardSummary() {
  const supabase = createServiceClient();
  let orders;
  if (!supabase) {
    orders = await listOrders({ limit: 500 });
  } else {
    // Counters need statuses, not customer addresses, items or source JSON.
    const { data, error } = await supabase.from('orders')
      .select('id,status,payment_status,internal_status,shipment_status,fulfillment_status,awb_number,installation_status,feedback_status')
      .neq('source', 'merged')
      .order('source_created_at', { ascending: false, nullsFirst: false })
      .order('id', { ascending: false })
      .limit(500);
    if (error) {
      // Retain the existing compatibility path for older schemas.
      orders = await listOrders({ limit: 500 });
    } else {
      const shipments = await latestShipmentMapForOrders(supabase, data.map(order => order.id), 'order_id,status,waybill,updated_at');
      orders = data.map(order => mapOrderRow(withLatestShipment(order, shipments.get(order.id))));
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  const paidActiveOrders = orders.filter(isPaidActiveOrder);
  return {
    newOrders: paidActiveOrders.filter(order => order.internal_status === 'new' || order.internal_status === 'awaiting_packing').length,
    ordersToPack: paidActiveOrders.filter(order => ['new', 'awaiting_packing'].includes(order.internal_status)).length,
    shipmentsToBook: paidActiveOrders.filter(order => order.internal_status === 'replacement_required' || (['packed', 'awaiting_packing'].includes(order.internal_status) && !order.awb_number && !isWixFulfilled(order))).length,
    pickupPending: orders.filter(order => order.shipment_status === 'pickup_pending').length,
    deliveredToday: orders.filter(order => order.shipment_status === 'delivered' && String(order.updated_at || '').startsWith(today)).length,
    openIssues: orders.filter(order => ['issue_reported', 'warranty_case'].includes(order.internal_status)).length,
    avgOrderToShipmentHours: 18,
    avgShipmentToDeliveryDays: 3.2,
    failedPickups: orders.filter(order => order.shipment_status === 'failed_delivery').length,
    rtoCount: orders.filter(order => order.internal_status === 'rto').length,
    installationCompletionRate: completionRate(orders, 'installation_status', 'installed_successfully'),
    feedbackCompletionRate: completionRate(orders, 'feedback_status', ['positive_feedback', 'negative_feedback', 'review_received', 'ugc_received'])
  };
}

export async function updateOrder(id, payload) {
  const supabase = createServiceClient();
  if (!supabase) return { ok: true, demo: true, order: { ...getSeedOrder(id).order, ...payload } };

  const orderPatch = {
    source: payload.source,
    external_order_id: payload.external_order_id,
    order_number: payload.order_number,
    payment_status: payload.payment_status,
    total_amount: payload.order_value,
    bike_model: payload.bike_model,
    product_variant: payload.product_variant,
    quantity: payload.quantity,
    internal_status: payload.internal_status,
    shipment_status: payload.shipment_status,
    installation_status: payload.installation_status,
    feedback_status: payload.feedback_status,
    installation_method: payload.installation_method,
    install_location: payload.install_location,
    garage_name: payload.garage_name,
    garage_contact_person: payload.garage_contact_person,
    garage_phone: payload.garage_phone,
    garage_email: payload.garage_email,
    garage_address: payload.garage_address,
    garage_city: payload.garage_city,
    garage_state: payload.garage_state,
    garage_pincode: payload.garage_pincode,
    assigned_operator: payload.assigned_operator,
    tags: splitTags(payload.tags),
    notes: payload.notes,
    courier: payload.courier,
    awb_number: payload.awb_number,
    tracking_url: payload.tracking_url,
    delivery_method: payload.delivery_method,
    updated_at: new Date().toISOString()
  };

  const { data: current } = await supabase.from('orders').select('*').eq('id', id).single();

  // Keep shipment_status and internal_status in sync when order is marked as delivered
  if (orderPatch.internal_status === 'delivered') {
    orderPatch.shipment_status = 'delivered';
  }

  // Auto-mark shipment as delivered if delivery_method is selected
  if (orderPatch.delivery_method && orderPatch.delivery_method !== 'unknown') {
    orderPatch.shipment_status = 'delivered';
    const preDeliveryStatuses = ['new', 'details_verified', 'awaiting_packing', 'packed', 'shipment_booked', 'pickup_pending', 'in_transit'];
    const currentInternalStatus = orderPatch.internal_status || current?.internal_status || 'new';
    if (preDeliveryStatuses.includes(currentInternalStatus)) {
      orderPatch.internal_status = 'installation_pending';
    }
  }

  // Auto-mark order internal_status if shipment_status is delivered
  if (orderPatch.shipment_status === 'delivered') {
    const preDeliveryStatuses = ['new', 'details_verified', 'awaiting_packing', 'packed', 'shipment_booked', 'pickup_pending', 'in_transit'];
    const currentInternalStatus = orderPatch.internal_status || current?.internal_status || 'new';
    if (preDeliveryStatuses.includes(currentInternalStatus)) {
      orderPatch.internal_status = 'installation_pending';
    }
  }

  const existingColumns = new Set(Object.keys(current || {}));
  const { patch: safeOrderPatch, skipped } = existingColumns.size
    ? filterExistingColumns(orderPatch, existingColumns)
    : { patch: orderPatch, skipped: [] };
  const { error } = await supabase.from('orders').update(safeOrderPatch).eq('id', id);
  if (error) return { ok: false, error: error.message };
  const relatedWrites = await persistRelatedOrderState(supabase, id, payload, skipped, current);

  await supabase.from('status_history').insert({
    order_id: id,
    field_name: 'order_update',
    old_value: current ? JSON.stringify(pickAuditFields(current)) : '',
    new_value: JSON.stringify(pickAuditFields(safeOrderPatch)),
    notes: payload.change_notes || 'Operator updated order details',
    actor_name: payload.actor_name || 'Operator'
  });

  return { ok: true, skipped_columns: skipped, warnings: relatedWrites.warnings };
}

function filterExistingColumns(patch, existingColumns) {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
  return {
    patch: Object.fromEntries(entries.filter(([column]) => existingColumns.has(column))),
    skipped: entries.filter(([column]) => !existingColumns.has(column)).map(([column]) => column)
  };
}

async function persistRelatedOrderState(supabase, orderId, payload, skippedColumns, currentOrder = {}) {
  const warnings = [];
  const missing = new Set(skippedColumns);

  if (currentOrder?.customer_id) {
    const { error } = await supabase
      .from('customers')
      .update(stripUndefined({
        name: payload.customer_name,
        email: payload.email,
        phone: payload.phone,
        tax_id: payload.buyer_gst,
        tax_id_type: payload.buyer_gst_type,
        updated_at: new Date().toISOString()
      }))
      .eq('id', currentOrder.customer_id);
    if (error) warnings.push(`Customer details were not persisted: ${error.message}`);
  }

  const addressResult = await persistOrderAddresses(supabase, orderId, payload, currentOrder);
  warnings.push(...addressResult.warnings);

  if (missing.has('installation_status') || missing.has('installation_method')) {
    const installationPatch = stripUndefined({
      order_id: orderId,
      status: payload.installation_status,
      installation_method: payload.installation_method,
      install_location: payload.install_location,
      garage_name: payload.garage_name,
      garage_contact_person: payload.garage_contact_person,
      garage_phone: payload.garage_phone,
      garage_email: payload.garage_email,
      garage_address: payload.garage_address,
      garage_city: payload.garage_city,
      garage_state: payload.garage_state,
      garage_pincode: payload.garage_pincode,
      notes: payload.change_notes,
      updated_at: new Date().toISOString()
    });
    const { data: existing } = await supabase
      .from('installation_status')
      .select('id')
      .eq('order_id', orderId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const result = existing?.id
      ? await supabase.from('installation_status').update(installationPatch).eq('id', existing.id)
      : await supabase.from('installation_status').insert(installationPatch);
    if (result.error) warnings.push(`Installation state was not persisted: ${result.error.message}`);
  }

  if (missing.has('feedback_status')) {
    const { error } = await supabase.from('feedback').insert({
      order_id: orderId,
      status: payload.feedback_status,
      feedback_text: payload.change_notes || null
    });
    if (error) warnings.push(`Feedback state was not persisted: ${error.message}`);
  }

  return { warnings };
}

async function persistOrderAddresses(supabase, orderId, payload, currentOrder = {}) {
  const warnings = [];
  const shippingPayload = addressPayload('shipping', payload);
  const billingPayload = addressPayload('billing', payload);

  const shipping = await upsertOrderAddress(supabase, {
    orderId,
    customerId: currentOrder.customer_id,
    existingAddressId: currentOrder.shipping_address_id,
    foreignKey: 'shipping_address_id',
    address: shippingPayload
  });
  if (shipping.error) warnings.push(`Shipping address was not persisted: ${shipping.error}`);

  const billing = await upsertOrderAddress(supabase, {
    orderId,
    customerId: currentOrder.customer_id,
    existingAddressId: currentOrder.billing_address_id,
    foreignKey: 'billing_address_id',
    address: billingPayload
  });
  if (billing.error) warnings.push(`Billing address was not persisted: ${billing.error}`);

  return { warnings };
}

async function upsertOrderAddress(supabase, { orderId, customerId, existingAddressId, foreignKey, address }) {
  if (!hasAddressValue(address)) return {};
  const row = {
    ...address,
    customer_id: customerId || null,
    updated_at: new Date().toISOString()
  };
  if (existingAddressId) {
    const { error } = await supabase.from('customer_addresses').update(row).eq('id', existingAddressId);
    return error ? { error: error.message } : {};
  }

  const { data, error } = await supabase
    .from('customer_addresses')
    .insert({ ...row, created_at: new Date().toISOString() })
    .select()
    .single();
  if (error) return { error: error.message };

  const { error: orderError } = await supabase
    .from('orders')
    .update({ [foreignKey]: data.id, updated_at: new Date().toISOString() })
    .eq('id', orderId);
  return orderError ? { error: orderError.message } : {};
}

function addressPayload(type, payload) {
  const prefix = `${type}_`;
  return stripUndefined({
    address_type: type,
    name: payload[`${prefix}name`] || payload.customer_name,
    phone: payload[`${prefix}phone`] || payload.phone,
    address_line1: payload[`${prefix}address_line1`] || (type === 'shipping' ? payload.address_line1 : undefined),
    address_line2: payload[`${prefix}address_line2`] || (type === 'shipping' ? payload.address_line2 : undefined),
    city: payload[`${prefix}city`] || (type === 'shipping' ? payload.city : undefined),
    state: payload[`${prefix}state`] || (type === 'shipping' ? payload.state : undefined),
    postal_code: payload[`${prefix}pincode`] || (type === 'shipping' ? payload.pincode : undefined),
    country: payload[`${prefix}country`] || (type === 'shipping' ? payload.country : undefined)
  });
}

function hasAddressValue(address) {
  return ['name', 'phone', 'address_line1', 'address_line2', 'city', 'state', 'postal_code', 'country']
    .some(key => address[key] !== undefined && address[key] !== null && address[key] !== '');
}

export async function createManualOrder(payload) {
  const supabase = createServiceClient();
  const duplicate = await detectDuplicate(payload);
  if (duplicate) return { ok: false, duplicate };
  if (!supabase) {
    return { ok: true, demo: true, id: `demo-${Date.now()}` };
  }

  const { data: customer, error: customerError } = await supabase
    .from('customers')
    .insert({
      name: payload.customer_name,
      email: payload.email,
      phone: payload.phone
    })
    .select()
    .single();
  if (customerError) return { ok: false, error: customerError.message };

  const { data: address, error: addressError } = await supabase
    .from('customer_addresses')
    .insert({
      customer_id: customer.id,
      address_type: 'shipping',
      name: payload.customer_name,
      phone: payload.phone,
      address_line1: payload.address_line1,
      address_line2: payload.address_line2,
      city: payload.city,
      state: payload.state,
      postal_code: payload.pincode,
      country: payload.country || 'IN'
    })
    .select()
    .single();
  if (addressError) return { ok: false, error: addressError.message };

  const { data: order, error } = await supabase
    .from('orders')
    .insert({
      wix_order_id: null,
      external_order_id: payload.external_order_id || `MAN-${Date.now()}`,
      order_number: payload.order_number || payload.external_order_id,
      source: payload.source || 'manual',
      customer_id: customer.id,
      shipping_address_id: address.id,
      payment_status: payload.payment_status || 'paid',
      total_amount: payload.order_value,
      currency: payload.currency || 'INR',
      source_created_at: payload.order_date || new Date().toISOString(),
      internal_status: 'new',
      shipment_status: 'not_booked',
      installation_status: 'not_contacted',
      feedback_status: 'feedback_pending',
      bike_model: payload.bike_model,
      product_variant: payload.product_variant,
      quantity: payload.quantity || 1,
      assigned_operator: payload.assigned_operator,
      tags: splitTags(payload.tags),
      notes: payload.notes
    })
    .select()
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, id: order.id };
}

export async function bookShipment(orderId, payload) {
  const action = payload.booking_action || 'book_courier';
  if (action === 'save_manual_awb') payload = { ...payload, awb_number: normalizeManualAwb(payload.awb_number) };
  const validation = validateShipmentPayload(payload, { manualAwb: action === 'save_manual_awb' });
  if (validation.length) return { ok: false, validation };
  const supabase = createServiceClient();

  if (!supabase) {
    return { ok: true, demo: true, awb_number: payload.awb_number || 'DEMOAWB123' };
  }

  if (action === 'book_courier') return bookCourierShipment(orderId, payload, supabase);

  if (!payload.awb_number) return { ok: false, validation: ['AWB is required for manual shipment save'] };
  const trackingUrl = payload.tracking_url || trackingUrlFor(payload.courier, payload.awb_number);

  const existingShipment = await findShipmentWithSameAwb(supabase, orderId, payload.courier, payload.awb_number);
  if (existingShipment) {
    return finishManualShipmentSave(supabase, orderId, payload, trackingUrl, existingShipment, true);
  }

  const shipmentInsert = {
    order_id: orderId,
    shipment_type: payload.shipment_type || 'original',
    direction: ['reverse', 'rto'].includes(payload.shipment_type) ? 'reverse' : 'forward',
    courier_code: payload.courier,
    status: 'shipment_booked',
    waybill: payload.awb_number,
    pickup_location: payload.pickup_location,
    length_cm: payload.length_cm,
    width_cm: payload.width_cm,
    height_cm: payload.height_cm,
    weight_grams: payload.weight_grams,
    cod_amount: payload.payment_mode === 'COD' ? payload.product_value : 0,
    label_url: payload.label_url,
    carrier_response: {
      booking_status: 'manual_or_adapter_ready',
      insurance: payload.insurance === 'on',
      payment_mode: payload.payment_mode,
      replacement_part: payload.shipment_type === 'replacement' ? payload.replacement_part || null : null,
      courier_response: payload.courier_response || null
    }
  };
  let { data: shipment, error: shipmentError } = await insertShipmentWithLegacyFallback(supabase, shipmentInsert);
  if (shipmentError && isDuplicateShipmentError(shipmentError)) {
    shipment = await findShipmentWithSameAwb(supabase, orderId, payload.courier, payload.awb_number);
    shipmentError = shipment ? null : shipmentError;
  }
  if (shipmentError) return { ok: false, error: shipmentError.message };
  return finishManualShipmentSave(supabase, orderId, payload, trackingUrl, shipment, false);
}

async function findShipmentWithSameAwb(supabase, orderId, courierCode, waybill) {
  const { data, error } = await supabase
    .from('shipments')
    .select('*')
    .eq('order_id', orderId)
    .not('waybill', 'is', null)
    .order('updated_at', { ascending: false })
    .limit(100);
  if (error) return null;
  return findMatchingShipment(data, { orderId, waybill });
}

async function finishManualShipmentSave(supabase, orderId, payload, trackingUrl, shipment, deduplicated) {
  if (shipment?.id) {
    const { error: trackingUrlError } = await supabase.from('shipments').update({ courier_code: payload.courier, tracking_url: trackingUrl || null, updated_at: new Date().toISOString() }).eq('id', shipment.id);
    if (trackingUrlError && !isMissingColumnError(trackingUrlError)) return { ok: false, error: trackingUrlError.message };
  }
  if (payload.label_url) {
    await syncOrderLabelSummary(supabase, orderId, {
      label_url: payload.label_url,
      label_format: inferLabelFormat(payload.label_url),
      label_error: null
    });
  }

  const { error } = await updateOrderShipmentSummary(supabase, orderId, {
    courier: payload.courier,
    awb_number: payload.awb_number,
    tracking_url: trackingUrl,
    shipment_waybill: payload.awb_number,
    shipment_courier_code: payload.courier,
    shipment_status: 'shipment_booked',
    internal_status: 'shipment_booked',
    shipment_booked_at: new Date().toISOString()
  });
  if (error) return { ok: false, error: error.message };

  // Saving an AWB only books the shipment. Fulfillment is an explicit action.
  const wixSync = null;
  let wooWriteback = null;
  let trackingReconciliation = null;
  let whatsapp = null;
  try {
    const { findOrderById } = await import('@/src/store.js');
    const { getConfig } = await import('@/src/config.js');
    const { getCrmSettings } = await import('./data-settings.js');
    const { applyCrmSettingsToConfig } = await import('./settings.js');
    const { supportsAutomaticTracking } = await import('@/src/shipmentValidation.js');
    const { writeWooShipmentOnBooked, isWooCommerceOrder } = await import('@/src/wooShipmentSync.js');
    const order = await findOrderById(orderId);
    const config = applyCrmSettingsToConfig(getConfig(), await getCrmSettings());
    if (order && isWooCommerceOrder(order)) {
      wooWriteback = await writeWooShipmentOnBooked(
        order,
        {
          ...shipment,
          waybill: payload.awb_number || shipment.waybill,
          courier_code: payload.courier || shipment.courier_code,
          tracking_url: trackingUrl,
          status: 'booked'
        },
        config
      );
    }
    const hydratedShipment = {
      ...shipment,
      order_id: orderId,
      waybill: payload.awb_number || shipment.waybill,
      courier_code: payload.courier || shipment.courier_code,
      tracking_url: trackingUrl,
      status: shipment.status || 'shipment_booked'
    };
    if (supportsAutomaticTracking(hydratedShipment.courier_code)) {
      const { reconcileShipmentTrackingNow } = await import('@/src/delhiveryTracking.js');
      const { createTrackingPickupFulfillHandler } = await import('@/src/shipmentChannelFulfillment.js');
      trackingReconciliation = await reconcileShipmentTrackingNow(hydratedShipment, config, {
        onShipmentStatusChanged: createTrackingPickupFulfillHandler(config, { trigger: 'manual-awb' })
      });
    } else if (hydratedShipment.direction !== 'reverse') {
      const { sendPickupConfirmationOnce } = await import('./whatsapp-notifications.js');
      whatsapp = await sendPickupConfirmationOnce(order, hydratedShipment, { db: supabase, config, trigger: 'manual-awb-unsupported-courier' });
    }
  } catch (error) {
    console.error(`[manual-awb-side-effects] soft-fail for order ${orderId}: ${error.message}`);
    trackingReconciliation = { ok: false, error: error.message };
  }

  return {
    ok: true,
    shipment,
    awb_number: payload.awb_number,
    tracking_url: trackingUrl,
    label_url: payload.label_url || '',
    wix_sync: wixSync,
    woo_writeback: wooWriteback,
    tracking_reconciliation: trackingReconciliation,
    whatsapp,
    deduplicated,
    message: deduplicated ? 'This AWB was already saved for the order; the existing shipment was reused.' : 'Shipment saved.'
  };
}

export async function cancelCourierShipment(orderId, shipmentId, { opsOnly = false } = {}) {
  const supabase = createServiceClient();
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const { data: shipment, error } = await supabase.from('shipments').select('*').eq('id', shipmentId).eq('order_id', orderId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!shipment) return { ok: false, error: 'Shipment not found.' };
  const mode = shipmentCancellationMode(shipment);
  if (mode === 'ops' || (mode === 'carrier' && opsOnly)) {
    return recordShipmentCancellation(supabase, orderId, shipment, {
      details: { scope: 'ops_only' },
      summary: 'Shipment marked cancelled in Ops',
      nextStep: ` Cancel AWB ${shipment.waybill} with ${shipment.courier_code || 'the courier'} separately.`
    });
  }
  if (mode === 'carrier' && String(shipment.courier_code).toLowerCase() === 'fedex') {
    let response;
    try {
      const { cancelFedexShipment } = await import('@/src/fedexShip.js');
      const { getConfig } = await import('@/src/config.js');
      response = await cancelFedexShipment(shipment.waybill, getConfig());
    } catch (cancelError) {
      return { ok: false, can_cancel_in_ops: true, error: cancelError.message || 'FedEx cancellation failed.' };
    }
    return recordShipmentCancellation(supabase, orderId, shipment, { details: { scope: 'carrier', response }, summary: 'FedEx confirmed the cancellation' });
  }
  if ((shipment.courier_code || '').toLowerCase() === 'shiprocket') {
    if (!canCancelShiprocket(shipment)) return { ok: false, error: 'Only Shiprocket bookings awaiting pickup can be cancelled.' };
    try {
      const { cancelShiprocketOrder } = await import('@/src/shiprocket.js');
      const { getConfig } = await import('@/src/config.js');
      const response = await cancelShiprocketOrder(shiprocketOrderId(shipment), getConfig());
      const { data: updated, error: updateError } = await supabase.from('shipments').update({ status: 'cancelled', carrier_response: { ...shipment.carrier_response, cancellation: response }, updated_at: new Date().toISOString() }).eq('id', shipment.id).select().single();
      if (updateError) return { ok: false, error: `Shiprocket cancellation succeeded but saving failed: ${updateError.message}` };
      const { reconcileOrderShipments } = await import('@/src/store.js');
      await reconcileOrderShipments(orderId);
      const { data: order } = await supabase.from('orders').select('id,status,payment_status,internal_status').eq('id', orderId).maybeSingle();
      const { data: legs } = await supabase.from('shipments').select('id,status,direction,waybill').eq('order_id', orderId);
      if (shipment.direction !== 'reverse' && !legs?.some(leg => leg.direction !== 'reverse' && leg.waybill && !/^(rto|returned|cancelled|failed)/.test(leg.status))) {
        await supabase.from('orders').update({ internal_status: order?.internal_status === 'replacement_required' ? 'replacement_required' : orderStatusAfterShipmentCancellation(order, shipment), fulfillment_status: 'NOT_FULFILLED', updated_at: new Date().toISOString() }).eq('id', orderId);
      }
      return { ok: true, shipment: updated, message: 'Shiprocket cancellation confirmed. Pickup booking cancelled.' };
    } catch (cancelError) { return { ok: false, error: cancelError.message }; }
  }
  if (!shipment.waybill) return { ok: false, error: 'This failed booking has no AWB to cancel.' };
  if (String(shipment.status || '').toLowerCase().startsWith('rto') || ['delivered', 'cancelled', 'returned', 'rto'].includes(String(shipment.status || '').toLowerCase())) {
    return { ok: false, error: `This shipment is already ${shipment.status}.` };
  }

  try {
    const { getConfig } = await import('@/src/config.js');
    const { cancelDelhiveryShipment } = await import('@/src/delhivery.js');
    let carrierResponse;
    try {
      carrierResponse = await cancelDelhiveryShipment(shipment.waybill, getConfig());
    } catch (cancelError) {
      return { ok: false, can_cancel_in_ops: true, error: cancelError.message || 'Delhivery cancellation failed.' };
    }
    const status = 'cancelled';
    const { data: updated, error: updateError } = await supabase.from('shipments').update({
      status,
      carrier_response: { ...(shipment.carrier_response || {}), cancellation: carrierResponse },
      updated_at: new Date().toISOString()
    }).eq('id', shipment.id).select().single();
    if (updateError) return { ok: false, error: updateError.message };
    const { data: order, error: orderError } = await supabase.from('orders').select('id,status,payment_status,internal_status,wix_order_id,wix_fulfillment_id').eq('id', orderId).maybeSingle();
    if (orderError) return { ok: false, error: orderError.message };
    let wixRollbackError = null;
    if (shipment.direction !== 'reverse' && order?.wix_fulfillment_id) {
      try {
        const { deleteWixFulfillment } = await import('@/src/wixFulfillment.js');
        await deleteWixFulfillment(order, order.wix_fulfillment_id, getConfig());
      } catch (error) {
        wixRollbackError = error.message;
      }
    }
    const { error: summaryError } = await updateOrderShipmentSummary(supabase, orderId, {
      shipment_status: status,
      internal_status: orderStatusAfterShipmentCancellation(order, shipment),
      ...(shipment.direction === 'reverse' ? {} : wixRollbackError
        ? { wix_fulfillment_status: 'rollback_failed', wix_fulfillment_error: wixRollbackError }
        : { fulfillment_status: 'NOT_FULFILLED', wix_fulfillment_status: 'cancelled', wix_fulfillment_id: null, wix_fulfillment_error: null }),
      updated_at: new Date().toISOString()
    });
    if (summaryError) return { ok: false, shipment: updated, error: summaryError.message };
    return wixRollbackError
      ? { ok: false, shipment: updated, error: `Delhivery cancellation succeeded, but Wix fulfillment rollback failed: ${wixRollbackError}` }
      : { ok: true, shipment: updated, message: `Delhivery cancellation accepted. Shipment marked ${status}.` };
  } catch (cancelError) {
    return { ok: false, error: cancelError.message || 'Delhivery cancellation failed.' };
  }
}

// Records a cancellation and updates the order. Never contacts the courier.
async function recordShipmentCancellation(supabase, orderId, shipment, { details, summary, nextStep = '' }) {
  const now = new Date().toISOString();
  const [{ data: order, error: orderError }, { data: legs, error: legsError }] = await Promise.all([
    supabase.from('orders').select('id,status,payment_status,internal_status,awb_number,wix_order_id,wix_fulfillment_id').eq('id', orderId).maybeSingle(),
    supabase.from('shipments').select('*').eq('order_id', orderId)
  ]);
  if (orderError || legsError || !order) return { ok: false, error: `${details.scope === 'carrier' ? `${summary}, but Ops could not save it: ` : ''}${(orderError || legsError)?.message || 'Order not found.'}` };
  const { data: updated, error: updateError } = await supabase.from('shipments').update({
    status: 'cancelled',
    carrier_response: { ...(shipment.carrier_response || {}), cancellation: { ...details, cancelled_at: now, previous_status: shipment.status } },
    updated_at: now
  }).eq('id', shipment.id).select().single();
  if (updateError) return { ok: false, error: `${details.scope === 'carrier' ? `${summary}, but Ops could not save it: ` : ''}${updateError.message}` };

  const message = `${summary}.${nextStep}`;
  if (shipment.direction === 'reverse') return { ok: true, shipment: updated, message };

  const active = remainingActiveShipment(legs || [], shipment.id);
  let patch;
  let wixRollbackError = null;
  if (active) {
    // Keep the order's progress; only stop showing the cancelled AWB.
    if (order.awb_number && order.awb_number !== shipment.waybill) return { ok: true, shipment: updated, message };
    patch = {
      courier: active.courier_code,
      awb_number: active.waybill,
      tracking_url: active.tracking_url || trackingUrlFor(active.courier_code, active.waybill) || null,
      shipment_waybill: active.waybill,
      shipment_courier_code: active.courier_code,
      shipment_status: active.status,
      shipment_label_url: active.label_url || null,
      shipment_label_format: active.label_format || null,
      shipment_label_error: active.label_error || null
    };
  } else {
    if (order.wix_fulfillment_id) {
      try {
        const { getConfig } = await import('@/src/config.js');
        const { deleteWixFulfillment } = await import('@/src/wixFulfillment.js');
        await deleteWixFulfillment(order, order.wix_fulfillment_id, getConfig());
      } catch (error) {
        wixRollbackError = error.message;
      }
    }
    patch = {
      shipment_status: 'cancelled',
      internal_status: order.internal_status === 'replacement_required' ? 'replacement_required' : orderStatusAfterShipmentCancellation(order, shipment),
      ...(wixRollbackError
        ? { wix_fulfillment_status: 'rollback_failed', wix_fulfillment_error: wixRollbackError }
        : { fulfillment_status: 'NOT_FULFILLED', ...(order.wix_fulfillment_id ? { wix_fulfillment_status: 'cancelled', wix_fulfillment_id: null, wix_fulfillment_error: null } : {}) })
    };
  }
  const { error: summaryError } = await updateOrderShipmentSummary(supabase, orderId, { ...patch, updated_at: now });
  if (summaryError) return { ok: false, shipment: updated, error: `${summary}, but the order could not be updated: ${summaryError.message}` };
  return wixRollbackError
    ? { ok: false, shipment: updated, error: `${summary}, but Wix fulfillment rollback failed: ${wixRollbackError}` }
    : { ok: true, shipment: updated, message };
}

export async function raiseDelhiveryPickup(orderId, shipmentId, input = {}) {
  const supabase = createServiceClient();
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const { data: shipment, error } = await supabase
    .from('shipments')
    .select('*')
    .eq('id', shipmentId)
    .eq('order_id', orderId)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!shipment) return { ok: false, error: 'Shipment not found.' };
  if (String(shipment.courier_code || '').toLowerCase() !== 'delhivery') {
    return { ok: false, error: 'Pickup requests are currently available only for Delhivery shipments.' };
  }
  if (shipment.direction === 'reverse') {
    return { ok: false, error: 'Reverse-pickup shipments are scheduled automatically by Delhivery.' };
  }
  if (!shipment.waybill) return { ok: false, error: 'An AWB is required before raising a pickup request.' };
  if (String(shipment.status || '').toLowerCase().startsWith('rto') || ['delivered', 'cancelled', 'returned', 'rto'].includes(String(shipment.status || '').toLowerCase())) {
    return { ok: false, error: `A pickup cannot be raised for a ${shipment.status} shipment.` };
  }

  try {
    const { getConfig } = await import('@/src/config.js');
    const { createDelhiveryPickupRequest } = await import('@/src/delhivery.js');
    const config = getConfig();
    const pickupLocation = await pickupLocationForShipment(supabase, shipment, input.pickup_location || config.delhivery.pickupLocation);
    const pickup = await createDelhiveryPickupRequest({
      pickupLocation,
      pickupDate: input.pickup_date,
      pickupTime: input.pickup_time,
      expectedPackageCount: input.expected_package_count || 1
    }, config);
    const { data: updated, error: updateError } = await supabase.from('shipments').update({
      status: ['pending', 'booked', 'shipment_booked'].includes(String(shipment.status || '').toLowerCase()) ? 'pickup_pending' : shipment.status,
      carrier_response: { ...(shipment.carrier_response || {}), pickup_request: { requested_at: new Date().toISOString(), response: pickup } },
      updated_at: new Date().toISOString()
    }).eq('id', shipment.id).select().single();
    if (updateError) return { ok: false, error: updateError.message };
    await updateOrderShipmentSummary(supabase, orderId, {
      shipment_status: updated.status,
      updated_at: new Date().toISOString()
    });
    return { ok: true, shipment: updated, pickup, message: 'Delhivery pickup request raised.' };
  } catch (pickupError) {
    return { ok: false, error: pickupError.message || 'Delhivery pickup request failed.' };
  }
}

// Wix fulfillment imports can create a newer tracking row without a warehouse.
// Reuse the registered location attached to the same order/AWB rather than
// submitting the global default (which may belong to another warehouse).
async function pickupLocationForShipment(supabase, shipment, fallback = '') {
  if (String(shipment.pickup_location || '').trim()) return shipment.pickup_location;
  if (shipment.order_id && shipment.waybill) {
    const { data, error } = await supabase
      .from('shipments')
      .select('pickup_location')
      .eq('order_id', shipment.order_id)
      .eq('waybill', shipment.waybill)
      .not('pickup_location', 'is', null)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`Could not resolve the Delhivery pickup location: ${error.message}`);
    if (String(data?.pickup_location || '').trim()) return data.pickup_location;
  }
  return fallback;
}

async function insertShipmentWithLegacyFallback(supabase, row) {
  const primary = await supabase.from('shipments').insert(row).select().single();
  if (!isMissingColumnError(primary.error) || !Object.hasOwn(row, 'shipment_type')) return primary;

  const legacyRow = { ...row };
  delete legacyRow.shipment_type;
  return supabase.from('shipments').insert(legacyRow).select().single();
}

export async function generateShipmentLabel(orderId) {
  const supabase = createServiceClient();
  if (!supabase) return { ok: true, demo: true, label_url: '' };
  const shipment = await latestShipmentForOrder(supabase, orderId);
  if (!shipment) return { ok: false, error: 'No shipment exists for this order.' };
  if (!shipment.waybill) return { ok: false, error: 'AWB is required before generating a label.' };
  if (shipment.label_url) return { ok: true, shipment, label_url: shipment.label_url };
  if ((shipment.courier_code || 'delhivery') !== 'delhivery') {
    return { ok: false, error: 'Label generation is currently configured only for Delhivery shipments.' };
  }

  try {
    const { getConfig } = await import('@/src/config.js');
    const { createShipmentLabel } = await import('@/src/labels.js');
    const label = await createShipmentLabel(shipment, getConfig());
    const { data: updated, error } = await supabase
      .from('shipments')
      .update({
        label_url: label.label_url,
        label_format: label.label_format,
        label_generated_at: label.label_generated_at,
        label_error: null,
        updated_at: new Date().toISOString()
      })
      .eq('id', shipment.id)
      .select()
      .single();
    if (error) return { ok: false, error: error.message };
    await syncOrderLabelSummary(supabase, orderId, label);
    return { ok: true, shipment: updated, label_url: label.label_url };
  } catch (error) {
    const message = error.message || 'Label generation failed.';
    await supabase
      .from('shipments')
      .update({ label_error: message, updated_at: new Date().toISOString() })
      .eq('id', shipment.id);
    await syncOrderLabelSummary(supabase, orderId, { label_url: null, label_format: null, label_error: message });
    return { ok: false, error: message };
  }
}

export async function downloadShipmentLabelFile(shipmentId) {
  const supabase = createServiceClient();
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };

  const { data: shipment, error } = await supabase
    .from('shipments')
    .select('*')
    .eq('id', shipmentId)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!shipment) return { ok: false, error: 'Shipment not found.' };
  const manualLabelPath = shipment.carrier_response?.manual_label_storage_path;
  if (manualLabelPath) {
    const { data: file, error: downloadError } = await supabase.storage.from('crm-attachments').download(manualLabelPath);
    if (downloadError) return { ok: false, error: downloadError.message };
    return {
      ok: true,
      body: Buffer.from(await file.arrayBuffer()),
      contentType: shipment.carrier_response?.manual_label_content_type || 'application/pdf',
      filename: shipment.carrier_response?.manual_label_filename || `shipping-label-${shipment.waybill}.pdf`
    };
  }
  if (!shipment.waybill) return { ok: false, error: 'AWB is required before downloading a label.' };
  if ((shipment.courier_code || 'delhivery') !== 'delhivery') {
    return { ok: false, error: 'Label download is currently configured only for Delhivery shipments.' };
  }

  try {
    const { getConfig } = await import('@/src/config.js');
    const { fetchShipmentLabelFile } = await import('@/src/labels.js');
    const file = await fetchShipmentLabelFile(shipment, getConfig());
    return { ok: true, ...file };
  } catch (error) {
    const message = error.message || 'Label download failed.';
    await supabase
      .from('shipments')
      .update({ label_error: message, updated_at: new Date().toISOString() })
      .eq('id', shipment.id);
    await syncOrderLabelSummary(supabase, shipment.order_id, { label_url: null, label_format: null, label_error: message });
    return { ok: false, error: message };
  }
}

export async function uploadManualShipmentLabel(shipmentId, file) {
  const supabase = createServiceClient();
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  if (!file || typeof file.arrayBuffer !== 'function') return { ok: false, error: 'Choose a label file to upload.' };
  if (file.size > 10 * 1024 * 1024) return { ok: false, error: 'Shipping labels must be 10 MB or smaller.' };
  const allowed = ['application/pdf', 'image/png', 'image/jpeg'];
  if (!allowed.includes(file.type)) return { ok: false, error: 'Upload a PDF, PNG, or JPEG shipping label.' };
  const { data: shipment, error } = await supabase.from('shipments').select('*').eq('id', shipmentId).maybeSingle();
  if (error || !shipment) return { ok: false, error: error?.message || 'Shipment not found.' };
  const extension = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/png' ? 'png' : 'jpg';
  const path = `shipping-labels/${shipment.id}/${Date.now()}.${extension}`;
  const { error: uploadError } = await supabase.storage.from('crm-attachments').upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
  if (uploadError) return { ok: false, error: uploadError.message };
  const labelUrl = `/api/crm/shipments/${shipment.id}/label-file`;
  const carrierResponse = { ...(shipment.carrier_response || {}), manual_label_storage_path: path, manual_label_content_type: file.type, manual_label_filename: safeUploadFilename(file.name, extension) };
  const { error: updateError } = await supabase.from('shipments').update({ label_url: labelUrl, label_format: extension, carrier_response: carrierResponse, updated_at: new Date().toISOString() }).eq('id', shipment.id);
  if (updateError) return { ok: false, error: updateError.message };
  await syncOrderLabelSummary(supabase, shipment.order_id, { label_url: labelUrl, label_format: extension, label_error: null });
  return { ok: true, label_url: labelUrl };
}

export async function uploadOrderShippingLabel(orderId, file, shipmentId = '') {
  const supabase = createServiceClient();
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  if (!file || typeof file.arrayBuffer !== 'function') return { ok: false, error: 'Choose a shipping-label PDF to upload.' };
  if (file.type !== 'application/pdf') return { ok: false, error: 'Upload a PDF shipping label.' };
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-') return { ok: false, error: 'The uploaded file is not a valid PDF.' };

  let shipmentQuery = supabase
    .from('shipments')
    .select('id')
    .eq('order_id', orderId);
  if (shipmentId) shipmentQuery = shipmentQuery.eq('id', shipmentId);
  else shipmentQuery = shipmentQuery.order('updated_at', { ascending: false }).limit(1);
  const { data: shipment, error } = await shipmentQuery.maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!shipment) return { ok: false, error: 'Book or save the shipment before uploading its label.' };

  return uploadManualShipmentLabel(shipment.id, file);
}

function safeUploadFilename(name, extension) {
  const base = String(name || `shipping-label.${extension}`).replace(/[^a-zA-Z0-9._ -]/g, '-');
  return base || `shipping-label.${extension}`;
}

async function bookCourierShipment(orderId, payload, supabase) {
  if (!['delhivery', 'fedex', 'shiprocket'].includes(payload.courier)) {
    return {
      ok: false,
      error: `${String(payload.courier || 'Selected courier').replaceAll('_', ' ')} booking is not configured yet. Use manual AWB save for this courier.`
    };
  }

  const { data: order, error } = await getShipmentBookingOrder(supabase, orderId);
  if (error) return { ok: false, error: error.message };
  if (!order) return { ok: false, error: 'Order not found.' };
  if (!isPaidStatus(order.payment_status)) return { ok: false, error: 'Only paid orders can be booked for shipment.' };
  const denied = directCourierBookingDeniedReason(order);
  if (denied) {
    return { ok: false, error: denied };
  }

  const serviceOptions = bookingOptionsForService(payload.service_code);
  if (payload.courier === 'shiprocket' && !Number(payload.shiprocket_courier_id)) return { ok: false, error: 'Get estimates and select a Shiprocket courier before booking.' };
  const shipmentType = payload.shipment_type || 'original';
  const previousShipment = await latestShipmentForOrder(supabase, orderId);
  const priorShipmentWasCancelled = canonicalStatusKey(previousShipment?.status).startsWith('rto') || ['cancelled', 'returned', 'rto', 'failed'].includes(canonicalStatusKey(previousShipment?.status));
  // A cancelled AWB cannot be reused by Delhivery. Always book its replacement
  // with a new internal reference, even when the operator leaves the form on
  // "Original order".
  const allowMultipleShipments =
    shipmentType !== 'original' ||
    priorShipmentWasCancelled ||
    isTruthy(payload.allow_multiple_shipments || payload.rebook_shipment);
  const retryShiprocket = payload.courier === 'shiprocket' && previousShipment?.courier_code === 'shiprocket' && previousShipment.status === 'failed' && !previousShipment.waybill;
  const orderNumberOverride = retryShiprocket ? previousShipment.order_number : allowMultipleShipments ? await nextShipmentOrderNumber(supabase, order) : '';
  const { getConfig } = await import('@/src/config.js');
  const { bookWixOrder, bookWixOrderById, bookAmazonOrder, bookAmazonOrderById, bookWooCommerceOrder, bookWooCommerceOrderById } = await import('@/src/booking.js');
  const config = configWithShipmentDefaults(getConfig(), payload, serviceOptions);
  const bookingMetadata = {
    source: 'crm',
    courierCode: payload.courier,
    shippingMode: serviceOptions.shippingMode,
    internationalService: serviceOptions.internationalService,
    reverse: serviceOptions.reverse === true,
    serviceCode: payload.service_code,
    shipmentType,
    replacementPart: shipmentType === 'replacement' ? payload.replacement_part || null : null,
    pickupLocation: payload.pickup_location,
    courierId: Number(payload.shiprocket_courier_id) || undefined,
    insurance: payload.insurance === 'on',
    allowMultipleShipments,
    orderNumberOverride,
    deliveryOverride: deliveryOverrideFromCrm(order, payload)
  };

  try {
    const source = normalizeDirectBookingSource(order.source);
    let result;
    if (source === 'amazon') {
      result = order.raw_order
        ? await bookAmazonOrder(order.raw_order, config, bookingMetadata)
        : await bookAmazonOrderById(order.id, config, bookingMetadata);
    } else if (source === 'woocommerce' || source === 'woo') {
      result = order.raw_order
        ? await bookWooCommerceOrder(order.raw_order, config, { ...bookingMetadata, dbOrderId: order.id })
        : await bookWooCommerceOrderById(order.id, config, bookingMetadata);
    } else {
      result = order.raw_order
        ? await bookWixOrder(order.raw_order, config, bookingMetadata)
        : await bookWixOrderById(order.wix_order_id || order.external_order_id, config, bookingMetadata);
    }
    const shipment = result.shipment || {};
    const awb = shipment.waybill || '';
    const trackingUrl = shipment.tracking_url || trackingUrlFor(payload.courier, awb);
    const { error: updateError } = await updateOrderShipmentSummary(supabase, orderId, {
      courier: payload.courier,
      awb_number: awb || null,
      tracking_url: trackingUrl || null,
      shipment_waybill: awb || null,
      shipment_courier_code: payload.courier,
      shipment_service_code: payload.service_code || null,
      shipment_service_mode: shipment.carrier_response?.courier_name || serviceOptions.internationalService || (serviceOptions.shippingMode === 'S' ? 'Surface' : 'Express'),
      shipment_status: normalizeBookedShipmentStatus(shipment.status),
      internal_status: awb || shipment.status === 'pending-international' ? 'shipment_booked' : 'pickup_pending',
      shipment_label_url: shipment.label_url || null,
      shipment_label_format: shipment.label_format || null,
      shipment_booked_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });
    if (updateError) return { ok: false, error: updateError.message, shipment };

    return {
      ok: true,
      skipped: result.skipped,
      shipment,
      awb_number: awb,
      tracking_url: trackingUrl,
      label_url: shipment.label_url || '',
      message: payload.courier === 'shiprocket' && awb
        ? `Shipment booked. ${shipment.carrier_response?.pickup_confirmed ? 'Pickup confirmed for ' + shipment.carrier_response.pickup_response?.response?.pickup_scheduled_date + '.' : 'Pickup was not confirmed. Check Shiprocket to retry pickup.'}`
        : shipment.message || (awb ? 'Shipment booked with courier.' : 'Shipment queued without AWB.')
    };
  } catch (error) {
    return {
      ok: false,
      error: error.message || 'Courier booking failed.',
      shipment: error.shipment || null
    };
  }
}

async function nextShipmentOrderNumber(supabase, order) {
  const base = String(order.order_number || order.external_order_id || order.wix_order_id || order.id || '').trim();
  if (!base) return '';

  let request = supabase
    .from('shipments')
    .select('order_number')
    .eq('order_id', order.id)
    .order('created_at', { ascending: false })
    .limit(100);
  const primary = await request;
  let rows = primary.data || [];

  if (primary.error && !isMissingColumnError(primary.error)) return `${base}-2`;
  if (!rows.length && order.wix_order_id) {
    const legacy = await supabase
      .from('shipments')
      .select('order_number')
      .eq('legacy_order_id', order.wix_order_id)
      .order('created_at', { ascending: false })
      .limit(100);
    rows = legacy.data || [];
  }

  const escapedBase = escapeRegExp(base);
  const suffixPattern = new RegExp(`^${escapedBase}-(\\d+)$`);
  const maxSuffix = rows.reduce((max, row) => {
    const value = String(row.order_number || '').trim();
    if (value === base) return Math.max(max, 1);
    const match = value.match(suffixPattern);
    return match ? Math.max(max, Number(match[1]) || 1) : max;
  }, rows.length ? 1 : 1);
  return `${base}-${maxSuffix + 1}`;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isTruthy(value) {
  return value === true || value === 'true' || value === 'on' || value === '1' || value === 1;
}

async function getShipmentBookingOrder(supabase, orderId) {
  const primary = await supabase
    .from('orders')
    .select('id,wix_order_id,woo_order_id,external_order_id,order_number,source,payment_status,raw_order,shipping_address:customer_addresses!orders_shipping_address_id_fkey(name,phone,address_line1,address_line2,city,state,postal_code,country)')
    .eq('id', orderId)
    .maybeSingle();
  if (!isMissingColumnError(primary.error)) return primary;

  const legacy = await supabase
    .from('orders')
    .select('id,wix_order_id,order_number,payment_status,raw_order,shipping_address:customer_addresses!orders_shipping_address_id_fkey(name,phone,address_line1,address_line2,city,state,postal_code,country)')
    .eq('id', orderId)
    .maybeSingle();
  return {
    ...legacy,
    data: legacy.data
      ? {
          ...legacy.data,
          external_order_id: legacy.data.wix_order_id,
          source: 'wix'
        }
      : legacy.data
  };
}

function deliveryOverrideFromCrm(order, payload = {}) {
  const shipping = order.shipping_address || {};
  const [firstName, ...lastNameParts] = String(shipping.name || '').trim().split(/\s+/).filter(Boolean);
  return {
    address: {
      addressLine: payload.address_line1 || shipping.address_line1,
      addressLine2: shipping.address_line2,
      city: shipping.city,
      subdivision: shipping.state,
      country: payload.country || shipping.country,
      postalCode: payload.pincode || shipping.postal_code
    },
    contact: {
      firstName,
      lastName: lastNameParts.join(' '),
      phone: payload.phone || shipping.phone
    }
  };
}

async function updateOrderShipmentSummary(supabase, orderId, patch) {
  const primary = await supabase.from('orders').update(patch).eq('id', orderId);
  if (!isMissingColumnError(primary.error)) return primary;

  const legacyPatch = stripUndefined({
    shipment_waybill: patch.shipment_waybill || patch.awb_number,
    shipment_courier_code: patch.shipment_courier_code || patch.courier,
    shipment_service_code: patch.shipment_service_code,
    shipment_service_mode: patch.shipment_service_mode,
    shipment_status: patch.shipment_status,
    shipment_booked_at: patch.shipment_booked_at,
    updated_at: patch.updated_at || new Date().toISOString()
  });
  return supabase.from('orders').update(legacyPatch).eq('id', orderId);
}

function isMissingColumnError(error) {
  return Boolean(
    error &&
      (error.code === '42703' ||
        error.code === 'PGRST204' ||
        /column .* does not exist|could not find .* column|schema cache/i.test(error.message || ''))
  );
}

export async function updatePacking(orderId, payload) {
  const supabase = createServiceClient();
  if (!supabase) return { ok: true, demo: true };
  const items = Object.entries(payload)
    .filter(([key]) => key.startsWith('item:'))
    .map(([key, value]) => ({ item_name: key.slice(5), is_packed: value === 'on' }));

  for (const item of items) {
    await supabase
      .from('packing_checklists')
      .upsert({ order_id: orderId, ...item, checked_at: item.is_packed ? new Date().toISOString() : null }, { onConflict: 'order_id,item_name' });
  }

  const allPacked = items.length > 0 && items.every(item => item.is_packed);
  const { error } = await supabase
    .from('orders')
    .update({
      package_weight_grams: payload.package_weight_grams || null,
      package_length_cm: payload.package_length_cm || null,
      package_width_cm: payload.package_width_cm || null,
      package_height_cm: payload.package_height_cm || null,
      packing_photo_url: payload.packing_photo_url || null,
      internal_status: allPacked ? 'packed' : 'awaiting_packing',
      updated_at: new Date().toISOString()
    })
    .eq('id', orderId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function sendCommunication(orderId, messageType) {
  const supabase = createServiceClient();
  if (!supabase) return { ok: true, demo: true };
  const { error } = await supabase
    .from('orders')
    .update({
      last_message_type: messageType,
      last_communication_at: new Date().toISOString()
    })
    .eq('id', orderId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

function filterSeedOrders({ query = '', status = '', source = '', limit = 100, error = '' }) {
  return seedOrders
    .filter(order => !status || order.internal_status === status)
    .filter(order => !source || order.source === source)
    .filter(order => matchesOpsSearch(order, query))
    .slice(0, limit)
    .map(order => ({ ...order, _demo_error: error }));
}

function getSeedOrder(id, error = '') {
  const order = seedOrders.find(item => item.id === id) || seedOrders[0];
  return {
    order: { ...order, _demo_error: error },
    timeline: seedTimeline(order),
    packingChecklist: seedPackingChecklist(order),
    notes: order.notes ? [{ id: `${order.id}-note`, body: order.notes, actor_name: order.assigned_operator, created_at: order.order_date }] : [],
    attachments: []
  };
}

function mapOrderRow(row) {
  const display = orderDisplayDetails(row);
  const address = display.shipping;
  const billingAddress = display.billing;
  const customer = display.customer;
  const rawVat = display.tax;
  const installationRecord = latestRelatedRecord(row.installation_records || (Array.isArray(row.installation_status) ? row.installation_status : []));
  const feedbackRecord = latestRelatedRecord(row.feedback || []);
  return {
    id: row.id,
    external_order_id: row.external_order_id || row.wix_order_id,
    order_number: row.order_number,
    source: row.source || 'wix',
    customer_name: customer?.name || '',
    phone: customer?.phone || '',
    email: customer?.email || '',
    buyer_gst: customer?.tax_id || rawVat.id || '',
    buyer_gst_type: customer?.tax_id_type || rawVat.type || '',
    address_line1: address.address_line1 || '',
    address_line2: address.address_line2 || '',
    city: address.city || '',
    state: address.state || '',
    pincode: address.postal_code || '',
    country: address.country || 'IN',
    shipping_name: address.name || customer?.name || '',
    shipping_phone: address.phone || customer?.phone || '',
    shipping_address_line1: address.address_line1 || '',
    shipping_address_line2: address.address_line2 || '',
    shipping_city: address.city || '',
    shipping_state: address.state || '',
    shipping_pincode: address.postal_code || '',
    shipping_country: address.country || 'IN',
    billing_name: billingAddress.name || customer?.name || '',
    billing_company: display.billingCompany,
    billing_phone: billingAddress.phone || customer?.phone || '',
    billing_address_line1: billingAddress.address_line1 || '',
    billing_address_line2: billingAddress.address_line2 || '',
    billing_city: billingAddress.city || '',
    billing_state: billingAddress.state || '',
    billing_pincode: billingAddress.postal_code || '',
    billing_country: billingAddress.country || '',
    bike_model: row.bike_model || '',
    product_variant: row.product_variant || '',
    quantity: row.quantity || 1,
    payment_status: row.payment_status || '',
    fulfillment_status: row.fulfillment_status || '',
    wix_fulfillment_status: row.wix_fulfillment_status || '',
    wix_fulfillment_id: row.wix_fulfillment_id || '',
    wix_fulfillment_synced_at: row.wix_fulfillment_synced_at || '',
    wix_fulfillment_error: row.wix_fulfillment_error || '',
    order_value: row.total_amount || 0,
    subtotal_amount: row.subtotal || 0,
    shipping_amount: row.shipping_amount || 0,
    selected_shipping_title:
      row.selected_shipping_title ||
      row.raw_order?.shippingInfo?.title ||
      row.raw_order?.shippingInfo?.logistics?.selectedCarrierServiceOption?.title ||
      row.raw_order?.shippingInfo?.code ||
      '',
    tax_amount: row.tax_amount ?? display.taxAmount ?? 0,
    tax_recorded: row.tax_amount !== null && row.tax_amount !== undefined || display.taxAmount !== null,
    discount_amount: row.discount_amount || 0,
    currency: row.currency || 'INR',
    order_date: row.source_created_at,
    internal_status: canonicalStatusKey(row.internal_status || row.status || 'new'),
    shipment_status: row.shipment_status || 'not_booked',
    installation_status: scalarStatus(row.installation_status) || installationRecord?.status || 'not_contacted',
    installation_method: row.installation_method || installationRecord?.installation_method || 'unknown',
    install_location: row.install_location || installationRecord?.install_location || '',
    garage_name: row.garage_name || installationRecord?.garage_name || '',
    garage_contact_person: row.garage_contact_person || installationRecord?.garage_contact_person || '',
    garage_phone: row.garage_phone || installationRecord?.garage_phone || '',
    garage_email: row.garage_email || installationRecord?.garage_email || '',
    garage_address: row.garage_address || installationRecord?.garage_address || '',
    garage_city: row.garage_city || installationRecord?.garage_city || '',
    garage_state: row.garage_state || installationRecord?.garage_state || '',
    garage_pincode: row.garage_pincode || installationRecord?.garage_pincode || '',
    feedback_status: scalarStatus(row.feedback_status) || feedbackRecord?.status || 'feedback_pending',
    assigned_operator: row.assigned_operator || '',
    tags: row.tags || [],
    notes: row.notes || '',
    delivery_method: row.delivery_method || 'unknown',
    courier: row.courier || row.shipment_courier_code || '',
    awb_number: row.awb_number || row.shipment_waybill || '',
    label_url: row.label_url || row.shipment_label_url || '',
    label_format: row.label_format || row.shipment_label_format || '',
    label_error: row.label_error || row.shipment_label_error || '',
    tracking_url: row.tracking_url || '',
    chatwoot_contact_id: row.chatwoot_contact_id || '',
    chatwoot_conversation_id: row.chatwoot_conversation_id || '',
    last_communication_at: row.last_communication_at,
    last_message_type: row.last_message_type || '',
    items: mapOrderItems(row.order_items || [])
  };
}

function mapOrderItems(items = []) {
  return items.map(item => ({
    id: item.id,
    sku: item.sku || '',
    product_name: item.product_name || '',
    quantity: item.quantity || 1,
    item_price: item.item_price || 0,
    total_price: item.total_price || 0,
    hsn_code: item.hsn_code || '',
    tax_info: item.tax_info || {},
    raw_line_item: item.raw_line_item || {}
  }));
}


async function listLegacyOrders(supabase, { query = '', status = '', source = '', limit = 100 } = {}) {
  if (source && source !== 'wix') return [];
  let request = supabase
    .from('orders')
    .select(`
      id, wix_order_id, order_number, status, payment_status, fulfillment_status, total_amount, currency,
      source_created_at, source_updated_at, shipment_status, shipment_waybill, shipment_courier_code,
      shipment_label_url, shipment_label_format, shipment_label_error,
      selected_shipping_title, raw_order,
      customers(name,email,phone,tax_id,tax_id_type),
      shipping_address:customer_addresses!orders_shipping_address_id_fkey(name,phone,address_line1,address_line2,city,state,postal_code,country),
      billing_address:customer_addresses!orders_billing_address_id_fkey(name,phone,address_line1,address_line2,city,state,postal_code,country)
    `)
    .neq('source', 'merged')
    .order('source_created_at', { ascending: false })
    .limit(query ? 1000 : Math.max(limit, 100));

  if (status) {
    if (status === 'awaiting_packing' || status === 'new') request = request.eq('fulfillment_status', 'NOT_FULFILLED').in('payment_status', ['PAID', 'APPROVED']);
    else if (status === 'not_paid') request = request.not('payment_status', 'in', '(PAID,APPROVED)');
    else if (status === 'cancelled') request = request.eq('status', 'CANCELED');
    else if (status === 'completed' || status === 'fulfilled_no_tracking') request = request.eq('fulfillment_status', 'FULFILLED');
  }

  const { data, error } = await request;
  if (error) return null;
  const shipmentByOrderId = await latestShipmentMapForOrders(supabase, data.map(order => order.id));
  return data
    .map(order => mapLegacyOrderRow(order, shipmentByOrderId.get(order.id)))
    .filter(order => !status || order.internal_status === status || (status === 'new' && order.internal_status === 'awaiting_packing'))
    .filter(order => matchesOpsSearch(order, query))
    .slice(0, limit);
}

async function getLegacyOrder(supabase, id) {
  const { data, error } = await supabase
    .from('orders')
    .select(`
      id, wix_order_id, order_number, status, payment_status, fulfillment_status, total_amount, currency,
      source_created_at, source_updated_at, shipment_status, shipment_waybill, shipment_courier_code,
      shipment_label_url, shipment_label_format, shipment_label_error,
      selected_shipping_title, raw_order,
      customers(name,email,phone,tax_id,tax_id_type),
      shipping_address:customer_addresses!orders_shipping_address_id_fkey(name,phone,address_line1,address_line2,city,state,postal_code,country),
      billing_address:customer_addresses!orders_billing_address_id_fkey(name,phone,address_line1,address_line2,city,state,postal_code,country)
    `)
    .eq('id', id)
    .maybeSingle();
  if (error || !data) return null;
  const shipmentByOrderId = await latestShipmentMapForOrders(supabase, [data.id]);
  const order = mapLegacyOrderRow(data, shipmentByOrderId.get(data.id));
  return {
    order,
    timeline: [
      {
        id: `${order.id}-wix-import`,
        event_type: 'wix_order_synced',
        old_value: '',
        new_value: order.internal_status,
        notes: 'Order details are synced from Wix production.',
        created_at: order.order_date,
        actor_name: 'Wix'
      }
    ],
    packingChecklist: [],
    notes: order.notes ? [{ id: `${order.id}-note`, body: order.notes, actor_name: 'Wix', created_at: order.order_date }] : [],
    attachments: [],
    shipments: []
  };
}

async function latestShipmentMapForOrders(supabase, orderIds, columns = 'id,order_id,status,waybill,courier_code,direction,carrier_response,tracking_url,label_url,label_format,label_error,created_at,updated_at') {
  const ids = orderIds.filter(Boolean);
  const map = new Map();
  if (!ids.length) return map;
  for (let start = 0; start < ids.length; start += 100) {
    for (let offset = 0; ; offset += 1000) {
      const { data: rows, error } = await supabase
        .from('shipments')
        .select([...new Set([...columns.split(','), 'direction', 'created_at', 'id'])].join(','))
        .in('order_id', ids.slice(start, start + 100))
        .or('direction.is.null,direction.neq.reverse')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + 999);
      if (error) throw new Error(`Could not load outbound shipment tracking: ${error.message}`);
      for (const row of rows || []) {
        if (!map.has(row.order_id)) map.set(row.order_id, row);
      }
      if (!rows || rows.length < 1000) break;
    }
  }
  return map;
}

// The shipment tracker writes its most recent state to `shipments`. Order-level
// shipment fields are retained as a summary for compatibility, but may lag behind
// a tracking poll, so use the latest shipment whenever one exists.
function withLatestShipment(row, shipment) {
  if (!shipment) return row;
  if (row.internal_status === 'replacement_required' && row.shipment_waybill && shipment.waybill !== row.shipment_waybill) return row;
  return {
    ...row,
    shipment_status: shipment.status || row.shipment_status,
    courier: shipment.courier_code || '',
    awb_number: shipment.waybill || '',
    shipment_waybill: shipment.waybill || '',
    shipment_courier_code: shipment.courier_code || '',
    tracking_url: trackingUrlFromShipment({}, shipment),
    shipment_booked_at: shipment.created_at,
    label_url: row.label_url || row.shipment_label_url || shipment.label_url,
    label_format: row.label_format || row.shipment_label_format || shipment.label_format,
    label_error: row.label_error || row.shipment_label_error || shipment.label_error
  };
}

function mostRecentShipmentRecord(shipments) {
  const entries = Array.isArray(shipments) ? shipments : [];
  return entries.filter(shipment => shipment.direction !== 'reverse').reduce((latest, shipment) => {
    if (!latest) return shipment;
    const latestTime = new Date(latest.created_at || latest.updated_at || 0).getTime();
    const shipmentTime = new Date(shipment.created_at || shipment.updated_at || 0).getTime();
    return shipmentTime > latestTime ? shipment : latest;
  }, null);
}

function mapLegacyOrderRow(row, shipment) {
  const mapped = mapOrderRow(withLatestShipment({
    ...row,
    source: 'wix',
    external_order_id: row.wix_order_id,
    internal_status: legacyInternalStatus(row),
    installation_status: 'not_contacted',
    installation_method: 'unknown',
    feedback_status: 'feedback_pending',
    tracking_url: trackingUrlFromShipment(row, shipment)
  }, shipment));
  const raw = row.raw_order || {};
  mapped.items = mapRawWixLineItems(raw.lineItems || raw.line_items || []);
  const firstItem = raw.lineItems?.[0] || raw.line_items?.[0] || {};
  mapped.bike_model = mapped.bike_model || firstItem.descriptionLines?.find?.(line => /bike|model/i.test(line.name?.original || ''))?.plainText?.original || '';
  mapped.product_variant = mapped.product_variant || firstItem.productName?.original || firstItem.productName || '';
  mapped.quantity = mapped.quantity || firstItem.quantity || 1;
  return mapped;
}

function mapRawWixLineItems(items = []) {
  return items.map((item, index) => ({
    id: item.id || item._id || item.lineItemId || `raw-${index}`,
    sku: item.physicalProperties?.sku || item.sku || '',
    product_name: item.productName?.original || item.productName?.translated || item.productName || item.name || '',
    quantity: item.quantity || 1,
    item_price: moneyAmount(item.price?.amount || item.lineItemPrice?.amount || item.priceData?.price),
    total_price: moneyAmount(item.totalPrice?.amount || item.lineItemPrice?.amount || item.priceData?.totalPrice),
    hsn_code: '',
    tax_info: {},
    raw_line_item: item
  }));
}

function moneyAmount(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'object') return moneyAmount(value.amount || value.value);
  const number = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(number) ? number : 0;
}

function trackingUrlFromShipment(row, shipment) {
  if (shipment?.tracking_url) return shipment.tracking_url;
  const tracking = shipment?.carrier_response?.trackingInfo || {};
  if (tracking.trackingLink) return tracking.trackingLink;
  const awb = shipment ? shipment.waybill : row.shipment_waybill;
  const courier = shipment ? shipment.courier_code : row.shipment_courier_code;
  if (!awb) return '';
  if (courier === 'fedex') return `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(awb)}`;
  if (courier === 'usps') return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(awb)}`;
  if (courier === 'dtdc') return `https://trackcourier.io/track-and-trace/dtdc/${encodeURIComponent(awb)}`;
  if (courier === 'aramex') return `https://www.aramex.com/track/results?ShipmentNumber=${encodeURIComponent(awb)}`;
  if (courier === 'uniuni') return `https://www.uniuni.com/tracking/?no=${encodeURIComponent(awb)}`;
  if (courier === 'shiprocket') return `https://shiprocket.co/tracking/${encodeURIComponent(awb)}`;
  return `https://www.delhivery.com/track/package/${encodeURIComponent(awb)}`;
}

function legacyInternalStatus(row) {
  if (row.status === 'CANCELED') return 'cancelled';
  if (!isPaidStatus(row.payment_status)) return 'not_paid';
  const shipmentStatus = row.shipment_status || '';
  const hasTracking = Boolean(row.shipment_waybill);
  if (shipmentStatus === 'delivered') return 'installation_pending';
  if (shipmentStatus === 'in-transit') return 'in_transit';
  if (shipmentStatus === 'pending-international') return 'shipment_booked';
  if (hasTracking) return 'shipment_booked';
  if (row.fulfillment_status === 'FULFILLED') return 'fulfilled_no_tracking';
  return 'awaiting_packing';
}

function isPaidStatus(status) {
  return ['PAID', 'APPROVED', 'paid', 'approved'].includes(status);
}

function isPaidActiveOrder(order) {
  return isPaidStatus(order.payment_status) && !['cancelled', 'not_paid', 'fulfilled', 'fulfilled_no_tracking', 'completed'].includes(order.internal_status) && !isWixFulfilled(order);
}

export function isWixFulfilled(order = {}) {
  if (order.internal_status === 'replacement_required') return false;
  return String(order.fulfillment_status || '').trim().toUpperCase() === 'FULFILLED';
}

function mapOrderDetail(row) {
  const latestShipment = row.internal_status === 'replacement_required' ? row.shipments?.find(s => s.waybill && s.waybill === row.shipment_waybill) || mostRecentShipmentRecord(row.shipments) : mostRecentShipmentRecord(row.shipments);
  const order = mapOrderRow(withLatestShipment(row, latestShipment));
  const payment = relationFirst(row.payment_refs);
  return {
    order,
    items: order.items,
    payment: payment ? {
      payment_status: payment.payment_status || '',
      payment_method: payment.payment_method || '',
      transaction_ref: payment.transaction_ref || '',
      paid_amount: payment.paid_amount || 0,
      refunded_amount: payment.refunded_amount || 0,
      authorized_amount: payment.authorized_amount || 0,
      currency: payment.currency || order.currency || 'INR',
      raw_payment: payment.raw_payment || {}
    } : null,
    timeline: (row.status_history || []).map(item => ({
      id: item.id,
      event_type: item.field_name,
      old_value: item.old_value,
      new_value: item.new_value,
      notes: item.notes,
      created_at: item.created_at,
      actor_name: item.actor_name
    })),
    packingChecklist: row.packing_checklists || [],
    notes: row.notes || [],
    attachments: row.attachments || [],
    shipments: row.shipments || []
  };
}

async function detectDuplicate(payload) {
  const existing = await listOrders({ limit: 500 });
  const day = String(payload.order_date || '').slice(0, 10);
  return existing.find(order => {
    const sameContact = (payload.phone && order.phone === payload.phone) || (payload.email && order.email === payload.email);
    const sameExternal = payload.external_order_id && order.external_order_id === payload.external_order_id;
    const sameOrder = sameContact && order.address_line1 === payload.address_line1 && order.product_variant === payload.product_variant && String(order.order_date || '').slice(0, 10) === day;
    return sameExternal || sameOrder;
  });
}

async function latestShipmentForOrder(supabase, orderId) {
  const { data, error } = await supabase
    .from('shipments')
    .select('*')
    .eq('order_id', orderId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return null;
  return data;
}

async function syncOrderLabelSummary(supabase, orderId, label) {
  await supabase
    .from('orders')
    .update({
      shipment_label_url: label.label_url || null,
      shipment_label_format: label.label_format || null,
      shipment_label_error: label.label_error || null,
      updated_at: new Date().toISOString()
    })
    .eq('id', orderId);
}

function bookingOptionsForService(serviceCode = 'express') {
  if (serviceCode === 'surface') return { shippingMode: 'S' };
  if (['reverse_pickup', 'shiprocket_return'].includes(serviceCode)) return { shippingMode: 'E', reverse: true };
  if (serviceCode === 'dlv_saver') return { internationalService: 'DLV Saver' };
  if (serviceCode === 'deferred_express') return { internationalService: 'Deferred Express' };
  return { shippingMode: 'E' };
}

function configWithShipmentDefaults(config, payload, serviceOptions) {
  return {
    ...config,
    delhivery: {
      ...config.delhivery,
      // The booking form lets the operator choose a registered Delhivery
      // warehouse. Use that value when constructing the carrier payload.
      pickupLocation: String(payload.pickup_location || '').trim() || config.delhivery.pickupLocation
    },
    defaults: {
      ...config.defaults,
      weightGrams: Number(payload.weight_grams) || config.defaults.weightGrams,
      lengthCm: Number(payload.length_cm) || config.defaults.lengthCm,
      widthCm: Number(payload.width_cm) || config.defaults.widthCm,
      heightCm: Number(payload.height_cm) || config.defaults.heightCm,
      paymentMode: payload.payment_mode === 'COD' ? 'COD' : 'Prepaid',
      shippingMode: serviceOptions.shippingMode || config.defaults.shippingMode
    }
  };
}

function normalizeBookedShipmentStatus(status) {
  if (status === 'booked') return 'shipment_booked';
  if (status === 'pending-international') return 'pending-international';
  if (status === 'failed') return 'failed_delivery';
  return status || 'shipment_booked';
}

function inferLabelFormat(labelUrl) {
  return String(labelUrl || '').toLowerCase().includes('.pdf') ? 'pdf' : 'url';
}

function isIndiaCountry(country) {
  return ['IN', 'INDIA', ''].includes(String(country || 'IN').trim().toUpperCase());
}

function trackingUrlFor(courier, awb) {
  if (!awb) return '';
  if (courier === 'fedex') return `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(awb)}`;
  if (courier === 'shree_maruti') return `https://trackcourier.io/shree-maruti/${encodeURIComponent(awb)}`;
  return `https://www.delhivery.com/track/package/${encodeURIComponent(awb)}`;
}

function splitTags(value) {
  if (Array.isArray(value)) return value;
  return String(value || '').split(',').map(tag => tag.trim()).filter(Boolean);
}

function stripUndefined(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
}

function latestRelatedRecord(records) {
  if (!Array.isArray(records) || !records.length) return null;
  return [...records].sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')))[0];
}

function relationFirst(value) {
  if (Array.isArray(value)) return latestRelatedRecord(value) || value[0] || null;
  return value || null;
}

function scalarStatus(value) {
  return Array.isArray(value) ? '' : value;
}

function pickAuditFields(row) {
  return {
    internal_status: row.internal_status,
    shipment_status: row.shipment_status,
    installation_status: row.installation_status,
    feedback_status: row.feedback_status,
    courier: row.courier,
    awb_number: row.awb_number
  };
}

function completionRate(orders, field, doneValue) {
  if (!orders.length) return 0;
  const done = orders.filter(order => Array.isArray(doneValue) ? doneValue.includes(order[field]) : order[field] === doneValue).length;
  return Math.round((done / orders.length) * 100);
}
