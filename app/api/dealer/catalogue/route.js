import { dealerContext } from '@/lib/dropship/auth';
import { catalogue } from '@/lib/dropship/catalogue';
export async function GET() {
 try {
  const { db, dealer } = await dealerContext();
  const products = (await catalogue(db)).map(p => ({ ...p, unit_price_paise: p.category === '16k' ? dealer.price_16k_paise : dealer.price_19k_paise }));
  return Response.json({ products }, { headers: { 'Cache-Control': 'no-store' } });
 } catch (e) { return Response.json({ error: e.message }, { status: e.message === 'UNAUTHORIZED' ? 401 : e.message === 'FORBIDDEN' ? 403 : 503 }); }
}
