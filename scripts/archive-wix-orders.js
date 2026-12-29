// Saves every Wix order's payments, refunds and tracking into Ops, plus a full JSON
// copy on disk, so the Wix plan can be cancelled. Reads Wix only; never writes to it.
//
//   node scripts/archive-wix-orders.js --out=<dir outside Git>            dry run
//   node scripts/archive-wix-orders.js --out=<dir outside Git> --apply    save to Ops
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { buildWixArchive, WIX_ARCHIVE_KEY } from '../lib/crm/wix-archive.js';
import { getConfig } from '../src/config.js';
import { isSupabaseConfigured, SupabaseRestClient } from '../src/supabase.js';
import { fetchWixOrderRecords, searchWixOrders } from '../src/wix.js';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const outArg = args.find(arg => arg.startsWith('--out='))?.slice(6);
const config = getConfig();
if (!outArg) fail('Pass --out=<directory outside Git>. The copy contains customer data.');
if (!config.wix.authToken || !config.wix.siteId) fail('WIX_AUTH_TOKEN and WIX_SITE_ID are required.');
if (!isSupabaseConfigured(config)) fail('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');

const orders = [];
let cursor = '';
do {
  const page = await searchWixOrders({ limit: 100, cursor }, config);
  orders.push(...page.orders);
  cursor = page.pagingMetadata?.cursors?.next || '';
} while (cursor);

const records = new Map();
for (let start = 0; start < orders.length; start += 50) {
  const batch = await fetchWixOrderRecords(orders.slice(start, start + 50).map(order => order.id), config);
  batch.forEach((record, id) => records.set(id, record));
}

const db = new SupabaseRestClient(config);
const rows = await readRows();
const rowByWixId = new Map(rows.map(row => [row.wix_order_id, row]));
const missing = orders.filter(order => !rowByWixId.has(order.id));
const withoutPaymentRow = orders.filter(order => rowByWixId.has(order.id) && !paymentRow(rowByWixId.get(order.id)));

const outDir = resolve(outArg);
mkdirSync(outDir, { recursive: true, mode: 0o700 });
const outFile = join(outDir, `wix-orders-${new Date().toISOString().replaceAll(':', '-')}.json`);
writeFileSync(outFile, JSON.stringify({
  exported_at: new Date().toISOString(),
  orders: orders.map(order => ({ order, ...records.get(order.id) })),
  ops_payment_rows_before: rows.map(paymentRow).filter(Boolean)
}), { mode: 0o600 });

console.log(`Wix orders: ${orders.length}. In Ops: ${orders.length - missing.length}. Copy saved to ${outFile}`);
if (missing.length) fail(`Not in Ops: ${missing.map(order => order.number).join(', ')}. Run npm run sync:wix-crm first.`);
if (withoutPaymentRow.length) fail(`No payment row in Ops: ${withoutPaymentRow.map(order => order.number).join(', ')}.`);
if (!apply) {
  console.log('Dry run: nothing written to Ops. Add --apply to save.');
  process.exit(0);
}

const queue = [...orders];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let order = queue.shift(); order; order = queue.shift()) {
    const payment = paymentRow(rowByWixId.get(order.id));
    await db.patch('payment_refs', `id=eq.${payment.id}`, {
      raw_payment: { ...(payment.raw_payment || {}), [WIX_ARCHIVE_KEY]: buildWixArchive(records.get(order.id)) }
    });
  }
}));

// Read everything back: saved records must equal Wix, and nothing else may have changed.
const after = new Map((await readRows()).map(row => [row.wix_order_id, paymentRow(row)]));
const wrong = orders.filter(order => {
  const { [WIX_ARCHIVE_KEY]: saved, ...rest } = after.get(order.id)?.raw_payment || {};
  const { [WIX_ARCHIVE_KEY]: _old, ...before } = paymentRow(rowByWixId.get(order.id)).raw_payment || {};
  const { archived_at: _at, ...content } = saved || {};
  return !isDeepStrictEqual(content, records.get(order.id)) || !isDeepStrictEqual(rest, before);
});
if (wrong.length) fail(`Saved, but verification failed for: ${wrong.map(order => order.number).join(', ')}`);
console.log(`Saved and verified ${orders.length} orders in Ops.`);

async function readRows() {
  const all = [];
  for (let offset = 0; ; offset += 200) {
    const page = await db.select('orders', `select=id,wix_order_id,payment_refs(id,raw_payment)&source=eq.wix&order=id&limit=200&offset=${offset}`);
    all.push(...page);
    if (page.length < 200) return all;
  }
}

function paymentRow(row) {
  return Array.isArray(row?.payment_refs) ? row.payment_refs[0] : row?.payment_refs;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
