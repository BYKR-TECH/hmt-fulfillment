import { dealerContext } from '@/lib/dropship/auth';
import { buildInvoicePdf } from '@/lib/crm/invoice-pdf';
export async function GET(_request, { params }) {
 try {
  const { db, dealer } = await dealerContext(), { id } = await params;
  const { data: saved, error } = await db.from('dropship_orders').select('*').eq('id', id).eq('dealer_id', dealer.id).maybeSingle();
  if (error || !saved) return new Response('Order not found', { status: 404 });
  const s = saved.shipping, b = saved.billing;
  const order = { order_number: `DS-${saved.order_number}`, order_date: saved.created_at, order_value: saved.total_paise / 100, shipping_amount: saved.shipping_paise / 100, customer_name: dealer.business_name, source: 'dropship', currency: 'INR', country: 'IN', shipping_name: s.name, shipping_phone: s.phone, shipping_address_line1: s.address_line1, shipping_address_line2: s.address_line2, shipping_city: s.city, shipping_state: s.state, shipping_pincode: s.pincode, shipping_country: 'IN', billing_name: dealer.business_name, billing_phone: b.phone, billing_address_line1: b.address_line1 || b.address_1, billing_address_line2: b.address_line2 || b.address_2, billing_city: b.city, billing_state: b.state, billing_pincode: b.pincode || b.postcode, billing_country: 'IN' };
  const items = saved.items.map(i => ({ product_name: i.name, sku: i.sku, quantity: i.quantity, total_price: i.total_paise / 100, item_price: i.unit_price_paise / 100 }));
  return new Response(buildInvoicePdf({ order, items, payment: {}, shipments: [] }, { proforma: true }), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="proforma-DS-${saved.order_number}.pdf"`, 'Cache-Control': 'private, no-store' } });
 } catch(e) { return new Response(e.message === 'UNAUTHORIZED' ? 'Sign in required' : 'Invoice unavailable', { status: e.message === 'UNAUTHORIZED' ? 401 : 403 }); }
}
