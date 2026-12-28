import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as constants from '../lib/crm/constants.js';
import { activeOutboundShipment, historyChange, nextOrderStep, paidAmount } from '../lib/crm/order-page.js';

const require = createRequire(import.meta.url);
const { transformSync } = require('next/dist/build/swc');
function load(file, mocks) {
  const { code } = transformSync(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    filename: file, jsc: { parser: { syntax: 'ecmascript', jsx: true }, transform: { react: { runtime: 'automatic' } }, target: 'es2022' }, module: { type: 'commonjs' }
  });
  const exports = {};
  runInNewContext(code, { exports, console, process: { env: {} }, require: name => mocks[name] || (name.startsWith('.') || name.startsWith('@/') ? {} : require(name)) });
  return exports;
}
const formMocks = { 'next/navigation': { useRouter: () => ({ refresh() {} }) }, '@/lib/crm/constants': constants };
const step = (internal_status, extra = {}, shipments = []) => nextOrderStep({ order: { internal_status, payment_status: 'PAID', ...extra }, shipments });

test('next step follows the order through packing, booking, pickup and delivery', () => {
  const booked = [{ waybill: 'A1', status: 'shipment_booked' }];
  assert.equal(step('new').href, '#packing');
  assert.equal(step('packed').href, '#booking');
  assert.equal(step('shipment_booked', {}, booked).title, 'Waiting for courier pickup');
  assert.equal(step('in_transit', {}, booked).tone, 'info');
  assert.equal(step('delivered', {}, booked).title, 'No action needed');
  assert.equal(step('replacement_required', {}, booked).href, '#booking');
  assert.equal(step('failed_delivery', {}, booked).tone, 'danger');
  assert.equal(step('cancelled').href, undefined);
  assert.equal(step('new', { payment_status: 'NOT_PAID' }).href, '#payment');
});

test('cancelled, returning and reverse legs do not count as a booked shipment', () => {
  assert.equal(activeOutboundShipment([
    { waybill: 'A', status: 'cancelled' }, { waybill: 'B', status: 'rto_in_transit' },
    { waybill: 'C', status: 'shipment_booked', direction: 'reverse' }, { status: 'pending' }
  ]), null);
  assert.equal(step('packed', { awb_number: 'A' }, [{ waybill: 'A', status: 'cancelled' }]).href, '#booking');
});

test('an unpaid order never reports its order value as paid', () => {
  assert.equal(paidAmount({ payment_status: 'NOT_PAID', order_value: 100 }, null), null);
  assert.equal(paidAmount({ payment_status: 'PAID', order_value: 100 }, { paid_amount: 0 }), 100);
  assert.equal(paidAmount({ payment_status: 'PARTIALLY_REFUNDED', order_value: 100 }, { paid_amount: 80 }), 80);
});

test('history shows changed fields rather than raw audit JSON', () => {
  assert.equal(historyChange('{"internal_status":"new","courier":"x"}', '{"internal_status":"packed","courier":"x","awb_number":"AB_1"}'), 'internal status: new → packed, AWB: empty → AB_1');
  assert.equal(historyChange('new', 'awaiting_packing'), 'new → awaiting packing');
  assert.equal(historyChange('', '{broken'), '');
});

test('Enter cannot book: the first submit button in the booking form is disabled', () => {
  const { ShipmentForm } = load('../components/shipment-form.jsx', formMocks);
  const html = renderToStaticMarkup(React.createElement(ShipmentForm, { order: { id: '1', courier: 'delhivery' } }));
  assert.match(html.match(/<button[^>]*type="submit"[^>]*>/)[0], /disabled/);
  assert.match(html, /value="book_courier"/);
});

test('a replacement booking is preselected and does not reuse the returning AWB', () => {
  const { ShipmentForm } = load('../components/shipment-form.jsx', formMocks);
  const html = renderToStaticMarkup(React.createElement(ShipmentForm, { order: { id: '1', courier: 'delhivery', internal_status: 'replacement_required', awb_number: 'OLD123' }, shipments: [{ id: 's' }] }));
  assert.match(html, /<option value="replacement" selected="">/);
  assert.match(html, /Book replacement/);
  assert.doesNotMatch(html, /OLD123/);
});

test('packing form restores saved package details and offers a working packed action', () => {
  const { PackingForm } = load('../components/packing-form.jsx', formMocks);
  const html = renderToStaticMarkup(React.createElement(PackingForm, { order: { id: '1', internal_status: 'new', package_weight_grams: 730 }, checklist: [{ item_name: 'Sticker', is_packed: true }] }));
  assert.match(html, /name="package_weight_grams" value="730"/);
  assert.match(html, /1 of 9|1<!-- --> of <!-- -->9/);
  assert.match(html, /value="mark_packed"/);
  assert.doesNotMatch(html, /Ready for pickup/);
});

test('packing marks an order packed only when complete or explicitly confirmed', async () => {
  const patches = [];
  const client = { from: table => ({ upsert: async () => ({}), update: patch => ({ eq: async () => { patches.push([table, patch.internal_status]); return { error: null }; } }) }) };
  const { updatePacking } = load('../lib/crm/data.js', { '@/lib/supabase/server': { createServiceClient: () => client } });
  await updatePacking('1', { 'item:Sticker': 'on', 'item:Zip ties': 'off' });
  await updatePacking('1', { 'item:Sticker': 'on', 'item:Zip ties': 'on' });
  await updatePacking('1', { 'item:Sticker': 'on', 'item:Zip ties': 'off', mark_packed: 'true' });
  assert.deepEqual(patches.map(([, status]) => status), ['awaiting_packing', 'packed', 'packed']);
});

test('the full order page renders a live-shaped order with linked note records', async () => {
  const row = {
    id: 'o1', order_number: '501', source: 'woocommerce', payment_status: 'PAID', internal_status: 'shipment_booked', total_amount: 100, currency: 'INR',
    notes: 'Leave with security', tags: ['priority'], customers: { name: 'Test Buyer', phone: '9000000000' },
    shipping_address: { address_line1: '1 Test Road', city: 'Pune', postal_code: '411001' }, order_items: [{ id: 'i1', product_name: 'Kit', quantity: 1, total_price: 100 }],
    payment_refs: [{ payment_status: 'PAID', paid_amount: 100 }], packing_checklists: [],
    shipments: [{ id: 's1', courier_code: 'delhivery', waybill: 'AWB1', status: 'shipment_booked', created_at: '2026-12-01T00:00:00Z' }],
    note_rows: [{ id: 'n1', body: 'Linked note', order_id: 'o1', note_type: 'automation', actor_name: 'Sync', created_at: '2026-12-01T00:00:00Z', customer_id: null, actor_user_id: null }],
    status_history: [{ id: 'h1', field_name: 'order_update', old_value: '{"internal_status":"new"}', new_value: '{"internal_status":"packed"}', notes: 'Edited', created_at: '2026-12-01T00:00:00Z' }]
  };
  let columns = '';
  const query = { select(value) { columns = value; return query; }, eq: () => query, single: async () => ({ data: row, error: null }) };
  const { orderDisplayDetails } = await import('../lib/crm/order-display.js');
  const data = load('../lib/crm/data.js', { '@/lib/supabase/server': { createServiceClient: () => ({ from: () => query }) }, './order-display.js': { orderDisplayDetails } });
  const detail = await data.getOrder('o1');
  assert.match(columns, /note_rows:notes\(\*\)/);
  assert.equal(detail.order.notes, 'Leave with security');

  const nothing = () => null;
  const orderPage = await import('../lib/crm/order-page.js');
  const { default: Page } = load('../app/orders/[id]/page.jsx', {
    'next/link': { __esModule: true, default: ({ prefetch, ...props }) => React.createElement('a', props) },
    'next/navigation': { notFound() { throw new Error('not found'); } },
    '@/components/app-shell': { AppShell: ({ children }) => React.createElement('main', null, children) },
    '@/components/order-detail-form': load('../components/order-detail-form.jsx', formMocks),
    '@/components/order-contents': load('../components/order-contents.jsx', { '@/lib/crm/data': data }),
    '@/components/order-status-control': load('../components/order-status-control.jsx', formMocks),
    '@/components/packing-form': load('../components/packing-form.jsx', formMocks),
    '@/components/shipment-form': load('../components/shipment-form.jsx', formMocks),
    '@/components/shipment-actions': { ShipmentActions: nothing },
    '@/components/shipping-label-upload': { ShippingLabelUpload: nothing },
    '@/components/status-pill': load('../components/status-pill.jsx', {}),
    '@/components/copy-button': { CopyButton: nothing },
    '@/components/disclosure': load('../components/disclosure.jsx', {}),
    '@/lib/crm/data': data,
    '@/lib/crm/data-settings': { getCrmSettings: async () => ({ shipment_defaults: { domestic: {} }, pickup_defaults: {} }) },
    '@/lib/crm/order-page': orderPage
  });
  const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ id: 'o1' }), searchParams: Promise.resolve({}) }));
  assert.match(html, /Leave with security/);
  assert.match(html, /Linked note/);
  assert.match(html, /internal status: new → packed/);
  assert.doesNotMatch(html, /\[object Object\]/);
});
