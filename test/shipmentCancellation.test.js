import assert from 'node:assert/strict';
import test from 'node:test';
import * as cancellation from '../lib/crm/shipment-cancellation.js';
const { orderStatusAfterShipmentCancellation, shipmentCancellationMode, shipmentCancellationPrompt } = cancellation;

test('cancelled forward shipment returns a paid source order to packing for rebooking', () => {
  for (const status of ['APPROVED', 'fulfilled', 'processing']) {
    assert.equal(orderStatusAfterShipmentCancellation({ status, payment_status: 'paid', internal_status: 'shipment_booked' }, { direction: 'forward' }), 'awaiting_packing');
  }
});
test('source order cancellation and unpaid restrictions survive shipment cancellation', () => {
  for (const status of ['CANCELED', 'cancelled']) {
    assert.equal(orderStatusAfterShipmentCancellation({ status, payment_status: 'PAID' }), 'cancelled');
  }
  assert.equal(orderStatusAfterShipmentCancellation({ status: 'APPROVED', payment_status: 'unpaid' }), 'not_paid');
});
test('cancelling a reverse pickup preserves the forward order workflow', () => {
  assert.equal(orderStatusAfterShipmentCancellation({ status: 'fulfilled', payment_status: 'paid', internal_status: 'installation_pending' }, { direction: 'reverse' }), 'installation_pending');
});

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
const require = createRequire(import.meta.url);
const { transformSync } = require('next/dist/build/swc');
const { code } = transformSync(readFileSync(new URL('../lib/crm/data.js', import.meta.url), 'utf8'), {
  filename: 'data.js', jsc: { parser: { syntax: 'ecmascript' }, target: 'es2022' }, module: { type: 'commonjs' }
});

test('successful carrier cancellation stores cancelled shipment and rebookable order', async () => {
  let shipment = { id: 's1', order_id: 'o1', courier_code: 'delhivery', waybill: 'AWB1', status: 'booked', direction: 'forward' };
  let order = { id: 'o1', status: 'APPROVED', payment_status: 'PAID', internal_status: 'shipment_booked' };
  const client = { from(table) {
    let patch;
    const query = {
      select: () => query, eq: () => query,
      update: value => { patch = value; return query; },
      maybeSingle: async () => ({ data: table === 'shipments' ? shipment : order }),
      single: async () => { shipment = { ...shipment, ...patch }; return { data: shipment }; },
      then: resolve => { order = { ...order, ...patch }; return Promise.resolve({ error: null }).then(resolve); }
    };
    return query;
  } };
  const mocks = {
    './shipment-cancellation.js': cancellation,
    '@/lib/supabase/server': { createServiceClient: () => client },
    '@/src/config.js': { getConfig: () => ({}) },
    '@/src/delhivery.js': { cancelDelhiveryShipment: async awb => { assert.equal(awb, 'AWB1'); return { status: true }; } }
  };
  const exports = {};
  runInNewContext(code, { exports, require: name => mocks[name] || {}, console });
  const result = await exports.cancelCourierShipment('o1', 's1');
  assert.equal(result.ok, true);
  assert.equal(shipment.status, 'cancelled');
  assert.equal(order.status, 'APPROVED');
  assert.equal(order.internal_status, 'awaiting_packing');
  assert.equal(order.shipment_status, 'cancelled');
  assert.equal(order.fulfillment_status, 'NOT_FULFILLED');
});

test('shipments created outside Ops are cancellable in Ops only', () => {
  const fedex = { courier_code: 'dtdc', waybill: 'F1', status: 'shipment_booked' };
  assert.equal(shipmentCancellationMode(fedex), 'ops');
  assert.equal(shipmentCancellationMode({ ...fedex, courier_code: 'fedex' }), 'carrier');
  assert.equal(shipmentCancellationMode({ ...fedex, courier_code: 'fedex', status: 'picked_up' }), 'ops');
  assert.equal(shipmentCancellationMode({ ...fedex, status: 'picked_up' }), 'ops');
  assert.equal(shipmentCancellationMode({ ...fedex, courier_code: 'shiprocket' }), 'ops');
  assert.equal(shipmentCancellationMode({ ...fedex, courier_code: 'delhivery' }), 'carrier');
  const booked = { ...fedex, courier_code: 'shiprocket', status: 'booked', carrier_response: { order_id: 1 } };
  assert.equal(shipmentCancellationMode(booked), 'carrier');
  assert.equal(shipmentCancellationMode({ ...booked, status: 'in-transit' }), null);
  for (const status of ['delivered', 'cancelled', 'canceled', 'returned', 'rto-in-transit']) assert.equal(shipmentCancellationMode({ ...fedex, status }), null);
  assert.equal(shipmentCancellationMode({ ...fedex, waybill: null }), null);
  assert.match(shipmentCancellationPrompt(fedex), /does NOT cancel it with the courier/);
  assert.doesNotMatch(shipmentCancellationPrompt(booked), /Ops only/);
});

async function cancelInOps(legs, orderFields = {}, id = 's1', options = { opsOnly: true }, couriers = {}) {
  const order = { id: 'o1', status: 'APPROVED', payment_status: 'PAID', internal_status: 'shipment_booked', fulfillment_status: 'FULFILLED', awb_number: 'F1', ...orderFields };
  const rows = legs.map(leg => ({ order_id: 'o1', courier_code: 'fedex', direction: 'forward', ...leg }));
  const client = { from(table) {
    let patch; let rowId;
    const apply = () => {
      if (table === 'orders') { if (patch) Object.assign(order, patch); return order; }
      const row = rows.find(item => item.id === rowId);
      if (patch) Object.assign(row, patch);
      return row;
    };
    const query = {
      select: () => query, update: value => { patch = value; return query; },
      eq: (key, value) => { if (key === 'id') rowId = value; return query; },
      maybeSingle: async () => ({ data: { ...apply() } }), single: async () => ({ data: { ...apply() } }),
      then: (resolve, reject) => Promise.resolve(patch ? (apply(), { error: null }) : { data: rows.map(row => ({ ...row })) }).then(resolve, reject)
    };
    return query;
  } };
  const exports = {};
  // Couriers are mocked only when a test passes one: otherwise contacting one fails.
  runInNewContext(code, { exports, console, require: name => ({
    './shipment-cancellation.js': cancellation, '@/lib/supabase/server': { createServiceClient: () => client },
    '@/src/config.js': { getConfig: () => ({}) }, ...couriers
  })[name] || {} });
  const result = await exports.cancelCourierShipment('o1', id, options);
  return { result, order, rows };
}

test('Ops-only cancellation of the last shipment makes the order rebookable', async () => {
  const { result, order, rows } = await cancelInOps([{ id: 's1', waybill: 'F1', status: 'shipment_booked' }]);
  assert.equal(result.ok, true);
  assert.equal(rows[0].status, 'cancelled');
  assert.equal(rows[0].carrier_response.cancellation.scope, 'ops_only');
  assert.equal(order.internal_status, 'awaiting_packing');
  assert.equal(order.fulfillment_status, 'NOT_FULFILLED');
});

test('Ops-only cancellation switches the order to its other active shipment', async () => {
  const { result, order, rows } = await cancelInOps([
    { id: 's1', waybill: 'F1', status: 'shipment_booked' },
    { id: 's2', waybill: 'F2', status: 'picked_up', tracking_url: 'https://track/F2' },
    { id: 's3', waybill: null, status: 'pending-international' }
  ]);
  assert.equal(result.ok, true);
  assert.equal(rows[1].status, 'picked_up');
  assert.equal(order.awb_number, 'F2');
  assert.equal(order.shipment_status, 'picked_up');
  assert.equal(order.internal_status, 'shipment_booked');
  assert.equal(order.fulfillment_status, 'FULFILLED');
});

test('Ops-only cancellation of an older or reverse shipment leaves the order alone', async () => {
  const older = await cancelInOps([{ id: 's1', waybill: 'F1', status: 'shipment_booked' }, { id: 's2', waybill: 'F2', status: 'picked_up' }], {}, 's2');
  assert.equal(older.order.awb_number, 'F1');
  assert.equal(older.order.internal_status, 'shipment_booked');
  const reverse = await cancelInOps([{ id: 's1', waybill: 'R1', status: 'booked', direction: 'reverse' }], { internal_status: 'installation_pending' });
  assert.equal(reverse.result.ok, true);
  assert.equal(reverse.order.internal_status, 'installation_pending');
});

test('FedEx booking is cancelled with FedEx and then recorded', async () => {
  const calls = [];
  const { result, order, rows } = await cancelInOps([{ id: 's1', waybill: 'F1', status: 'shipment_booked' }], {}, 's1', {}, {
    '@/src/fedexShip.js': { cancelFedexShipment: async awb => { calls.push(awb); return { output: { cancelledShipment: true } }; } }
  });
  assert.deepEqual(calls, ['F1']);
  assert.equal(result.ok, true);
  assert.equal(rows[0].status, 'cancelled');
  assert.equal(rows[0].carrier_response.cancellation.scope, 'carrier');
  assert.equal(order.internal_status, 'awaiting_packing');
});

test('courier refusal changes nothing and offers Ops-only cancellation', async () => {
  const refuse = async () => { throw new Error('not on this account'); };
  for (const [courier_code, module] of [['fedex', { '@/src/fedexShip.js': { cancelFedexShipment: refuse } }], ['delhivery', { '@/src/delhivery.js': { cancelDelhiveryShipment: refuse } }]]) {
    const { result, order, rows } = await cancelInOps([{ id: 's1', waybill: 'F1', status: 'shipment_booked', courier_code }], {}, 's1', {}, module);
    assert.equal(result.ok, false);
    assert.equal(result.can_cancel_in_ops, true);
    assert.match(result.error, /not on this account/);
    assert.equal(rows[0].status, 'shipment_booked');
    assert.equal(order.internal_status, 'shipment_booked');
  }
});

test('Ops-only request cannot cancel a finished shipment', async () => {
  const { result, rows } = await cancelInOps([{ id: 's1', waybill: 'F1', status: 'delivered', courier_code: 'delhivery' }]);
  assert.equal(result.ok, false);
  assert.equal(rows[0].status, 'delivered');
});
