import test from 'node:test';
import assert from 'node:assert/strict';
import { dealerTracking } from '../lib/dropship/tracking.js';
test('shows live Ops carrier status and AWB without exposing raw Ops fields', () => {
 const result = dealerTracking({id:'dealer-order'}, {status:'fulfilled',secret:'private'}, [{waybill:'52270010003334',courier_code:'delhivery',status:'delivered',request_payload:{private:true}}]);
 assert.equal(result.tracking_number,'52270010003334'); assert.equal(result.carrier_status,'delivered'); assert.equal(result.order_status,'fulfilled'); assert.ok(result.tracking_url.startsWith('https://')); assert.equal(result.secret,undefined); assert.equal(result.shipment_history[0].request_payload,undefined);
});
test('cancelled AWB stays in history without becoming an active shipment', () => {
 const result = dealerTracking({shipment_status:'cancelled'}, {status:'cancelled'}, [{waybill:'52270010004001',courier_code:'delhivery',status:'cancelled'}]);
 assert.equal(result.tracking_number,null); assert.equal(result.shipment_history[0].awb,'52270010004001');
});
