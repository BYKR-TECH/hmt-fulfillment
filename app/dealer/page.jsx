'use client';
import { useEffect, useState } from 'react';
import { createBrowserAuthClient } from '@/lib/supabase/browser';
const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value / 100);
export default function DealerPortal() {
 const [data, setData] = useState(null), [products, setProducts] = useState([]), [quantities, setQuantities] = useState({}), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
 async function reload() {
  const response = await fetch('/api/dealer/orders'); const body = await response.json();
  if (!response.ok) throw new Error(body.error); setData(body);
 }
 useEffect(() => { Promise.all([reload(), fetch('/api/dealer/catalogue').then(async r => { const b = await r.json(); if (!r.ok) throw new Error(b.error); setProducts(b.products); })]).catch(e => setMessage(e.message)); }, []);
 async function submit(event) {
  event.preventDefault(); setBusy(true); setMessage('');
  const form = event.currentTarget, values = Object.fromEntries(new FormData(form));
  const key = 'hmt-dealer-checkout-request';
  const requestId = sessionStorage.getItem(key) || crypto.randomUUID(); sessionStorage.setItem(key, requestId);
  try {
   const items = products.filter(p => Number(quantities[`${p.product_id}:${p.variation_id}`]) > 0).map(p => ({ product_id: p.product_id, variation_id: p.variation_id, quantity: Number(quantities[`${p.product_id}:${p.variation_id}`]) }));
   const response = await fetch('/api/dealer/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items, shipping: values, request_id: requestId }) });
   const body = await response.json(); if (!response.ok) throw new Error(body.error);
   sessionStorage.removeItem(key); setQuantities({}); form.reset(); await reload(); setMessage(`Order DS-${body.order.order_number} placed.`);
  } catch(e) { setMessage(e.message); } finally { setBusy(false); }
 }
 async function payment(event, orderId) {
  event.preventDefault(); setBusy(true); setMessage('');
  try {
   const response = await fetch(`/api/dealer/orders/${orderId}/payments`, { method: 'POST', body: new FormData(event.currentTarget) });
   const body = await response.json(); if (!response.ok) throw new Error(body.error); setMessage('Payment submitted for manual verification.'); await reload();
  } catch(e) { setMessage(e.message); } finally { setBusy(false); }
 }
 return <main className="plainPage" style={{ maxWidth: 1000, margin: 'auto', padding: 20 }}>
  <header><p>Hold My Throttle · Dealer portal</p><p>Review access: new portal orders and payments are recorded for Ops review. Carrier booking and WooCommerce sync are not yet available from this portal.</p><h1>{data?.dealer.business_name || 'Your account'}</h1><button onClick={async () => { await createBrowserAuthClient().auth.signOut(); location.href='/login?next=/dealer'; }}>Sign out</button></header>
  <p role="status">{message}</p>
  {data && <p>{data.dealer.payment_terms === 'pay_later' ? `Pay later · ${data.dealer.credit_days} days from order placement` : 'Prepaid · payment verification required before shipping'}. All catalogue prices include GST.</p>}
  <h2>Place an order</h2><form onSubmit={submit} className="panel" style={{ padding: 20 }}>
   {products.map(p => <label key={`${p.product_id}:${p.variation_id}`} style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 15, justifyContent: 'space-between' }}><span>{p.name}<br/>{money(p.unit_price_paise)}</span><input aria-label={`Quantity for ${p.name}`} type="number" min="0" max="1000" step="1" value={quantities[`${p.product_id}:${p.variation_id}`] || ''} onChange={e => setQuantities({ ...quantities, [`${p.product_id}:${p.variation_id}`]: e.target.value })} style={{ width: 90 }}/></label>)}
   {!products.length && <p>Catalogue is unavailable or awaiting configuration.</p>}
   <h3>Customer delivery address</h3><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))', gap: 15 }}>{[['name','Customer name'],['phone','Phone'],['address_line1','Address'],['address_line2','Address line 2'],['city','City'],['state','State'],['pincode','PIN code']].map(([name,label]) => <label key={name}>{label}<input name={name} required={name !== 'address_line2'} maxLength="300" pattern={name === 'pincode' ? '[0-9]{6}' : undefined}/></label>)}</div>
   <p>Total including GST: {money(products.reduce((sum,p) => sum + p.unit_price_paise * Number(quantities[`${p.product_id}:${p.variation_id}`] || 0), 0))}</p><button disabled={busy || !products.length}>Place order</button>
  </form>
  {data && <section className="panel" style={{ padding: 20, marginTop: 20 }}><h2>Recorded outstanding</h2><p>{money(data.orders.filter(o => o.shipment_status !== 'cancelled' && o.payment_status === 'unpaid').reduce((sum, o) => sum + o.total_paise, 0))}</p><p>Based on order payment statuses. Cancelled orders and payments needing reconciliation are excluded. Bank verification is separate.</p></section>}
  <h2>Orders and payments</h2>{data?.orders.map(order => <section className="panel" key={order.id} style={{ padding: 20, marginBottom: 20 }}>
   <h3>{order.source_order_number ? `Order #${order.source_order_number}` : `DS-${order.order_number}`} · {money(order.total_paise)}</h3><p>{new Date(order.created_at).toLocaleDateString('en-IN')} · Payment: {order.payment_status} · Order: {order.order_status || 'placed'} · Shipment: {order.carrier_status || order.shipment_status}</p><p>Due: {order.due_at ? new Date(order.due_at).toLocaleDateString('en-IN') : 'Not recorded'}</p>
   {order.reconciliation?.imported && <div><p>Imported history · WooCommerce #{order.woo_order_id} · Source status: {order.reconciliation.source_woo_status}</p><p>Historical prices retained. Historical due date is not established.</p>{order.reconciliation.notes?.map((note, i) => <p key={i}>{note}</p>)}</div>}
   <p>Deliver to: {order.shipping.name}, {[order.shipping.address_line1, order.shipping.city, order.shipping.state, order.shipping.pincode].filter(Boolean).join(', ')}</p>
   {order.tracking_number ? <p>AWB: <strong>{order.tracking_number}</strong> · {order.courier} {order.tracking_url && <a href={order.tracking_url} target="_blank" rel="noopener noreferrer">Track shipment</a>}</p> : <p>AWB: Not recorded</p>}
   {order.shipment_history?.length > 0 && <details><summary>Shipment history</summary>{order.shipment_history.map((s, i) => <p key={i}>{s.courier || 'Carrier'} · AWB: {s.awb || 'Not assigned'} · {s.status} {s.tracking_url && <a href={s.tracking_url} target="_blank" rel="noopener noreferrer">Track</a>}</p>)}</details>}
   <ul>{order.items.map((item,i) => <li key={i}>{item.name} × {item.quantity} · {money(item.unit_price_paise)} each · {money(item.total_paise)} total</li>)}</ul>
   <a href={`/api/dealer/orders/${order.id}/invoice`}>Download proforma invoice</a>
   {order.payment_status !== 'paid' && order.shipment_status !== 'cancelled' && <form onSubmit={e => payment(e,order.id)} style={{ display: 'grid', gap: 10, marginTop: 15 }}><label>Transaction reference<input name="reference" required maxLength="200"/></label><label>Amount paid (₹)<input type="number" name="amount" min="0.01" step="0.01" required/></label><label>Bank transfer receipt<input type="file" name="proof" accept="application/pdf,image/jpeg,image/png" required/></label><button disabled={busy}>Submit for verification</button></form>}
  </section>)}
 </main>;
}
