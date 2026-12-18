import { getConfig } from '../../src/config.js';
export async function catalogue(db) {
 const { data: rules, error } = await db.from('dropship_catalog_rules').select('*').eq('enabled', true);
 if (error) throw new Error('Catalogue configuration unavailable');
 const woo = getConfig().woocommerce;
 if (!woo.baseUrl || !woo.consumerKey || !woo.consumerSecret) throw new Error('WooCommerce is not configured');
 const headers = { Authorization: `Basic ${Buffer.from(`${woo.consumerKey}:${woo.consumerSecret}`).toString('base64')}` };
 async function read(path) {
  const response = await fetch(`${woo.baseUrl.replace(/\/$/, '')}/wp-json/wc/v3/${path}`, { headers, cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error('WooCommerce catalogue unavailable');
  return response.json();
 }
 const result = [];
 const configuredRules = rules || [];
 for (let offset = 0; offset < configuredRules.length; offset += 4) {
  const batches = await Promise.all(configuredRules.slice(offset, offset + 4).map(async rule => {
  const result = [];
  if (!['16k', '19k'].includes(rule.category)) return result;
  const product = await read(`products/${rule.woo_product_id}`);
  if (product.status !== 'publish') return result;
  if (product.type === 'variable') {
   for (let page = 1; page <= 100; page++) {
    const variants = await read(`products/${product.id}/variations?per_page=100&page=${page}`);
    for (const variant of variants) if (variant.status === 'publish') result.push({ product_id: product.id, variation_id: variant.id, name: `${product.name} — ${variant.attributes.map(a => a.option).join(', ')}`, sku: variant.sku, category: rule.category, enabled: true });
    if (variants.length < 100) break;
   }
  } else result.push({ product_id: product.id, variation_id: 0, name: product.name, sku: product.sku, category: rule.category, enabled: true });
  return result;
  }));
  result.push(...batches.flat());
 }
 return result;
}
