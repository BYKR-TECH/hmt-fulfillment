import { AppShell } from '@/components/app-shell';
import { requirePermission } from '@/lib/current-user';
import { createServiceClient } from '@/lib/supabase/server';
export const dynamic = 'force-dynamic';
export default async function Dropshipping() {
 await requirePermission('admin');
 const db = createServiceClient();
 const { data: dealers, error } = await db.from('dropship_dealers').select('*').order('business_name');
 if (error) return <AppShell><div className="plainPage"><h1>Dropshipping</h1><p>Database migration has not been applied.</p></div></AppShell>;
 const { data: orders } = await db.from('dropship_orders').select('*,dropship_dealers(business_name),dropship_payment_submissions(*)').order('created_at', { ascending: false }).limit(1000);
 const money = n => new Intl.NumberFormat('en-IN',{ style:'currency',currency:'INR' }).format(n/100);
 return <AppShell><div className="plainPage"><h1>Dropshipping</h1><h2>Dealers</h2>{dealers.map(d => <section className="panel" style={{padding:20,marginBottom:15}} key={d.id}><h3>{d.business_name}</h3><p>{d.active ? 'Active' : 'Inactive'} · {d.payment_terms} · {d.credit_days} credit days</p><p>₹16K kits: {money(d.price_16k_paise)} · ₹19K kits: {money(d.price_19k_paise)} (including GST)</p><p>Outstanding: {money((orders||[]).filter(o => o.dealer_id === d.id && o.payment_status !== 'paid').reduce((s,o) => s + o.total_paise - (o.dropship_payment_submissions||[]).filter(p => p.status==='accepted').reduce((a,p)=>a+p.amount_paise,0),0))}</p></section>)}<h2>Orders</h2>{orders?.map(o=><section className="panel" style={{padding:20,marginBottom:15}} key={o.id}><h3>DS-{o.order_number} · {o.dropship_dealers.business_name} · {money(o.total_paise)}</h3><p>Payment: {o.payment_status} · Shipment: {o.shipment_status} · WooCommerce: {o.woo_sync_status}</p><p>{o.tracking_number || 'Tracking not recorded'}</p><ul>{o.items.map((i,k)=><li key={k}>{i.name} × {i.quantity}</li>)}</ul>{o.dropship_payment_submissions.map(p=><div key={p.id}><p>{p.reference}: {money(p.amount_paise)} · {p.status}</p>{p.status==='pending' && <form method="POST" action="/api/dropshipping/payments"><input type="hidden" name="payment_id" value={p.id}/><button name="action" value="accept">Confirm payment</button><button name="action" value="reject">Reject</button></form>}</div>)}</section>)}</div></AppShell>;
}
