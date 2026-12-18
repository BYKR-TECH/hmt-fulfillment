import test from 'node:test';
import assert from 'node:assert/strict';
import { historicalPaymentEvidence } from '../lib/dropship/reconciliation.js';
test('explicit pending note overrides Woo paid timestamp and inferred Ops paid status', () => {
 const result = historicalPaymentEvidence({ status:'processing', date_paid:'2026-12-18T16:04:15', meta_data:[{key:'_payment_status_note',value:'Payment pending; production/processing underway'}] }, {payment_status:'paid'});
 assert.equal(result.status,'unpaid');
 assert.ok(result.pendingNote);
});
test('cancelled paid/unpaid conflict remains review', () => {
 assert.equal(historicalPaymentEvidence({date_paid:'2026-12-18'}, {status:'cancelled',payment_status:'not_paid'}).status,'review');
});
test('source payment evidence is preserved without inventing payment for on-hold orders', () => {
 assert.equal(historicalPaymentEvidence({status:'on-hold'},null).status,'unpaid');
 assert.equal(historicalPaymentEvidence({date_paid:'2026-12-01'},null).status,'paid');
});
