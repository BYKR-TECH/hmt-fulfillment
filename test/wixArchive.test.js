import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWixArchive, wixOrderRecord } from '../lib/crm/wix-archive.js';
import { permissionForPath } from '../lib/access-control.js';
import { fetchWixOrderRecords } from '../src/wix.js';

const raw_order = {
  lineItems: [{ id: 'l1', productName: { original: 'Kit' }, quantity: 2, refundQuantity: 1, price: { amount: '100.00' }, totalPriceAfterTax: { amount: '200.00' }, catalogReference: { options: { options: { Model: 'X1' } } } }],
  activities: [
    { id: 'a1', type: 'ORDER_PLACED', createdDate: '2026-01-01T00:00:00Z' },
    { id: 'a2', type: 'MERCHANT_COMMENT', createdDate: '2026-01-02T00:00:00Z', merchantComment: { message: 'Called customer' } }
  ]
};
const wix = {
  payments: [{ id: 'p1', amount: { amount: '200.00' }, status: 'APPROVED', regularPaymentDetails: { status: 'REFUNDED', paymentProvider: 'Razorpay', providerTransactionId: 'pay_1', gatewayTransactionId: 'g1' } }],
  refunds: [{ id: 'r1', summary: { refunded: { amount: '0' } }, details: { lineItems: [{ lineItemId: 'l1' }] }, transactions: [{ amount: { amount: '100' }, refundStatus: 'SUCCEEDED', externalRefund: true }] }],
  fulfillments: [{ id: 'f1', lineItems: [{ id: 'l1' }], trackingInfo: { trackingNumber: 'AWB1', shippingProvider: 'delhivery', trackingLink: 'javascript:alert(1)' } }]
};

test('a saved Wix order shows its payment, refund and tracking records', () => {
  const record = wixOrderRecord({ raw_order, payment_refs: { raw_payment: { wix_archive: buildWixArchive(wix, '2026-12-29T00:00:00Z') } } });
  assert.equal(record.archivedAt, '2026-12-29T00:00:00Z');
  assert.deepEqual(record.items[0].options, ['Model: X1']);
  assert.equal(record.items[0].refundedQuantity, 1);
  assert.equal(record.payments[0].providerTransactionId, 'pay_1');
  assert.equal(record.payments[0].status, 'REFUNDED');
  assert.equal(record.refunds[0].amount, 0, 'a recorded zero is not replaced by the requested amount');
  assert.equal(record.refunds[0].manual, true);
  assert.deepEqual(record.refunds[0].items, ['Kit']);
  assert.equal(record.fulfillments[0].trackingNumber, 'AWB1');
  assert.equal(record.fulfillments[0].trackingUrl, '', 'only web links are opened');
  assert.equal(record.activity[0].comment, 'Called customer');
});

test('an order that was never archived says so instead of failing', () => {
  const record = wixOrderRecord({ raw_order: null, payment_refs: [] });
  assert.equal(record.archivedAt, '');
  assert.deepEqual(record.payments, []);
});

test('Wix orders need order access, not just the dashboard', () => {
  assert.equal(permissionForPath('/wix-orders'), 'orders.view');
  assert.equal(permissionForPath('/wix-orders/abc'), 'orders.view');
});

test('an order missing from the Wix response stops the archive', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(JSON.stringify(String(url).includes('payments')
    ? { orderTransactions: [{ orderId: 'a', payments: [] }] }
    : { ordersWithFulfillments: [{ orderId: 'a', fulfillments: [] }] })));
  const config = { wix: { authToken: 'test', siteId: 'test' } };
  assert.deepEqual((await fetchWixOrderRecords(['a'], config)).get('a'), { payments: [], refunds: [], fulfillments: [] });
  await assert.rejects(fetchWixOrderRecords(['a', 'b'], config), /order b/);
});
