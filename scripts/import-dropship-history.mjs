/** Usage: node --env-file=.env.local scripts/import-dropship-history.mjs OPS.json WOO.json DEALER_ID [--apply]
 * Input snapshots contain customer data and must never be committed.
 */
import fs from 'node:fs';
import { historicalPaymentEvidence } from '../lib/dropship/reconciliation.js';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
const [opsPath, wooPath, dealerId, flag] = process.argv.slice(2);
if (!opsPath || !wooPath || !dealerId) throw Error('Provide Ops snapshot, Woo snapshot and explicit destination dealer UUID');
const ops = JSON.parse(fs.readFileSync(opsPath)), woo = JSON.parse(fs.readFileSync(wooPath));
const exactDealer = row => String(row.billing?.email || '').toLowerCase() === 'info@rideadventure.in' || /^ride\s+adventure$/i.test(String(row.billing?.company || '').trim());
const matchedWoo = woo.filter(exactDealer), matchedOps = ops.filter(row => exactDealer(row.raw_order || {}));
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession:false, autoRefreshToken:false } });
const { data: dealer, error } = await db.from('dropship_dealers').select('*').eq('id', dealerId).single(); if(error) throw error;
const byWoo = new Map(matchedOps.filter(o => o.woo_order_id).map(o => [Number(o.woo_order_id),o]));
const entries = matchedWoo.map(w => ({ w, o: byWoo.get(w.id), live:true }));
for(const o of matchedOps) if(!matchedWoo.some(w => w.id === Number(o.woo_order_id))) entries.push({w:o.raw_order,o,live:false});
const paise = n => Math.round(Number(n || 0) * 100);
const summary=[];
for(const { w,o,live } of entries) {
 const cancelled = o?.status === 'cancelled' || w.status === 'cancelled';
 const evidence = [];
 if(!live) evidence.push('Not found in current WooCommerce; retained from Ops snapshot.');
 const { status: paymentStatus, conflict, pendingNote } = historicalPaymentEvidence(w, o);
 if(pendingNote) evidence.push(`Explicit Woo payment note: ${pendingNote}. Paid timestamp does not establish receipt of funds.`);
 if(conflict) evidence.push('Cancelled Ops order is unpaid in order header but paid in stored Woo/payment records. Refund or balance needs manual reconciliation.');
 const shipmentRecords = o?.shipment_records || [];
 const delivered = shipmentRecords.find(s => s.status === 'delivered');
 const pickedUp = shipmentRecords.find(s => ['picked_up','in_transit','out_for_delivery','shipped'].includes(s.status));
 const shipment = delivered || pickedUp;
 const shipmentStatus = cancelled ? 'cancelled' : delivered ? 'delivered' : pickedUp ? 'shipped' : ['completed','shipped'].includes(w.status) || o?.fulfillment_status === 'fulfilled' ? 'unknown' : 'unshipped';
 if(shipmentStatus === 'unknown') evidence.push('Source marks fulfillment complete, but carrier delivery evidence is missing.');
 const items = w.line_items.map(i => { const total=paise(i.total)+paise(i.total_tax);return { product_id:i.product_id,variation_id:i.variation_id || 0,name:i.name,sku:i.sku,quantity:i.quantity,unit_price_paise:Math.round(total/i.quantity),total_paise:total,subtotal_paise:paise(i.total),tax_paise:paise(i.total_tax) }; });
 const total=paise(w.total), tax=paise(w.total_tax), shipping=paise(w.shipping_total)+paise(w.shipping_tax);
 if(total < tax+shipping) throw Error(`Invalid source amounts ${w.id}`);
 const s=w.shipping||{};
 const row={dealer_id:dealerId,source_ops_order_id:o?.id || null,source_order_number:String(w.number || o?.order_number || w.id),woo_order_id:Number(w.id),billing:w.billing,shipping:{name:[s.first_name,s.last_name].filter(Boolean).join(' '),phone:s.phone||w.billing?.phone||'',address_line1:s.address_1,address_line2:s.address_2,city:s.city,state:s.state,pincode:s.postcode,country:s.country},items,subtotal_paise:total-tax-shipping,tax_paise:tax,shipping_paise:shipping,payment_terms:dealer.payment_terms,credit_days:dealer.credit_days,payment_status:paymentStatus,shipment_status:shipmentStatus,due_at:null,paid_at:paymentStatus==='paid' ? w.date_paid_gmt ? w.date_paid_gmt+'Z' : null : null,tracking_number:shipment?.waybill || null,courier:shipment?.courier_code || null,woo_sync_status:live?'synced':'review',request_id:randomUUID(),created_at:w.date_created_gmt ? w.date_created_gmt+'Z' : o?.source_created_at,reconciliation:{imported:true,imported_at:new Date().toISOString(),live_woo:live,source_woo_status:w.status,source_ops_payment_status:o?.payment_status||null,source_payment_refs:o?.payments?.map(p=>({status:p.payment_status,paid_amount:p.paid_amount,reference:p.transaction_ref}))||[],source_shipments:shipmentRecords.map(s=>({status:s.status,waybill:s.waybill,courier:s.courier_code})),notes:evidence,terms_note:'Current dealer terms shown for account configuration only; historical payment due date is not established.'}};
 const { data: existing, error:lookupError }=await db.from('dropship_orders').select('id,dealer_id').eq('woo_order_id',row.woo_order_id).maybeSingle();if(lookupError)throw lookupError;
 if(existing && existing.dealer_id !== dealerId)throw Error('Source order already belongs to another dealer');
 if(flag==='--apply' && !existing){const {error}=await db.from('dropship_orders').insert(row);if(error)throw error;}
 summary.push({source_order:row.source_order_number,total:total/100,payment:paymentStatus,shipment:shipmentStatus,notes:evidence,action:existing?'already imported':flag==='--apply'?'imported':'planned'});
}
console.log(JSON.stringify({destination:dealer.business_name,orders:summary},null,2));
