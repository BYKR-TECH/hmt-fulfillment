import { isDealerSameOrigin } from '@/lib/dropship/origin';
import { dealerTracking } from '@/lib/dropship/tracking';
import { dealerContext } from '@/lib/dropship/auth';
import { catalogue } from '@/lib/dropship/catalogue';
import { priceOrder } from '@/lib/dropship/pricing';
export async function GET() {
 try {
  const { db, dealer } = await dealerContext();
  const { data: orders, error } = await db.from('dropship_orders').select('*').eq('dealer_id', dealer.id).order('created_at', { ascending: false }).limit(1000);
  if (error) throw new Error('Orders unavailable');
  const ids = orders.map(o => o.source_ops_order_id).filter(Boolean);
  let sourceOrders = [], shipments = [];
  if (ids.length) {
   const [source, tracking] = await Promise.all([db.from('orders').select('id,status,shipment_status').in('id', ids), db.from('shipments').select('order_id,waybill,courier_code,status,updated_at').in('order_id', ids).order('updated_at', { ascending: false })]);
   if (source.error || tracking.error) throw new Error('Shipment records unavailable');
   sourceOrders = source.data || []; shipments = tracking.data || [];
  }
  const visible = orders.map(o => dealerTracking(o, sourceOrders.find(s => s.id === o.source_ops_order_id), shipments.filter(s => s.order_id === o.source_ops_order_id)));
  return Response.json({ dealer: { business_name: dealer.business_name, payment_terms: dealer.payment_terms, credit_days: dealer.credit_days }, orders: visible }, { headers: { 'Cache-Control': 'no-store' } });
 } catch (e) { return failure(e); }
}
export async function POST(request) {
 try {
  if (!isDealerSameOrigin(request)) return Response.json({ error: 'Invalid origin' }, { status: 403 });
  const { db, dealer } = await dealerContext();
  const body = await request.json();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.request_id || '')) throw new Error('Invalid request ID');
  const { data: previous, error: previousError } = await db.from('dropship_orders').select('*').eq('dealer_id', dealer.id).eq('request_id', body.request_id).maybeSingle();
  if (previousError) throw new Error('Order lookup unavailable');
  if (previous) return Response.json({ order: previous });
  const shipping = {};
  for (const field of ['name', 'phone', 'address_line1', 'address_line2', 'city', 'state', 'pincode']) shipping[field] = String(body.shipping?.[field] || '').trim();
  if (Object.values(shipping).some(v => v.length > 300) || !shipping.name || !shipping.address_line1 || !shipping.city || !shipping.state || !/^\d{6}$/.test(shipping.pincode) || !/^\+?[\d ()-]{10,20}$/.test(shipping.phone)) throw new Error('Provide a valid Indian delivery address and phone');
  shipping.country = 'IN';
  const priced = priceOrder(dealer, body.items, await catalogue(db));
  const { total_paise, ...amounts } = priced;
  const { data: order, error } = await db.from('dropship_orders').insert({ ...amounts, dealer_id: dealer.id, billing: dealer.billing, shipping, payment_terms: dealer.payment_terms, credit_days: dealer.credit_days, due_at: new Date(Date.now() + dealer.credit_days * 86400000).toISOString(), request_id: body.request_id }).select().single();
  if (error?.code === '23505') {
   const { data: existing } = await db.from('dropship_orders').select('*').eq('dealer_id', dealer.id).eq('request_id', body.request_id).single();
   if (existing) return Response.json({ order: existing });
  }
  if (error) throw new Error('Order could not be saved');
  return Response.json({ order }, { status: 201 });
 } catch (e) { return failure(e); }
}
function failure(e) { return Response.json({ error: e.message }, { status: e.message === 'UNAUTHORIZED' ? 401 : e.message === 'FORBIDDEN' ? 403 : 400 }); }
