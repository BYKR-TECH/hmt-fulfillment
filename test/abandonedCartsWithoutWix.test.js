import test from 'node:test';
import assert from 'node:assert/strict';
import { syncAbandonedCartLeads } from '../lib/crm/abandoned-carts.js';

test('WooCommerce abandoned carts keep syncing without contacting Wix', async t => {
  const env = {
    SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'test', WIX_AUTH_TOKEN: 'expired', WIX_SITE_ID: 'site',
    WOO_BASE_URL: 'https://woo.example', WOO_CONSUMER_KEY: 'ck', WOO_CONSUMER_SECRET: 'cs', WOO_ABANDONED_CHECKOUT_SYNC_ENABLED: 'true'
  };
  const before = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => Object.entries(before).forEach(([key, value]) => { if (value === undefined) delete process.env[key]; else process.env[key] = value; }));
  let saved = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const address = String(url?.url || url);
    assert.doesNotMatch(address, /wixapis/);
    if (address.includes('woo.example')) {
      const first = !/[?&]page=([2-9]|\d\d)/.test(address);
      return new Response(JSON.stringify(first ? [{ id: 7, status: 'cancelled', total: '100', currency: 'INR', date_created_gmt: '2026-12-01T00:00:00', date_modified_gmt: '2026-12-01T00:00:00', billing: { first_name: 'Test', phone: '9999999999' }, line_items: [], meta_data: [] }] : []), { headers: { 'content-type': 'application/json' } });
    }
    if (address.includes('/abandoned_cart_leads') && init.method === 'POST') saved = JSON.parse(init.body);
    return new Response('[]', { headers: { 'content-type': 'application/json' } });
  });
  const result = await syncAbandonedCartLeads();
  assert.equal(result.ok, true, result.error);
  assert.ok(result.wooCommerceSynced >= 1);
  assert.equal(saved[0].source, 'woocommerce');
});
