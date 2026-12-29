import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { PERMISSION_GROUPS, ROLE_TEMPLATES } from '../lib/access-control.js';
import { ORDER_STATUSES, STATUS_FILTERS, isValidOrderStatus, selectableOrderStatuses } from '../lib/crm/constants.js';
import { orderDisplayDetails } from '../lib/crm/order-display.js';

const require = createRequire(import.meta.url);
const { transformSync } = require('next/dist/build/swc');
const at = path => new URL(`../${path}`, import.meta.url);

function loadData(db) {
  const { code } = transformSync(readFileSync(at('lib/crm/data.js'), 'utf8'), {
    filename: 'data.js', jsc: { parser: { syntax: 'ecmascript' }, target: 'es2022' }, module: { type: 'commonjs' }
  });
  const exports = {};
  runInNewContext(code, { exports, process, Map, Set, Date, Intl, require: name => {
    if (name === '@/lib/supabase/server') return { createServiceClient: () => db };
    if (name === './order-display.js') return { orderDisplayDetails };
    return {};
  } });
  return exports;
}

test('retired pages and routes are gone and not linked from navigation', () => {
  const nav = readFileSync(at('components/app-shared.jsx'), 'utf8');
  for (const page of ['finance', 'installation', 'feedback', 'packing', 'print']) {
    assert.equal(existsSync(at(`app/${page}/page.jsx`)), false);
    assert.ok(!nav.includes(`"/${page}"`));
  }
  for (const route of ['app/api/finance', 'app/api/integrations/amazon', 'app/api/crm/orders/[id]/communication', 'app/api/crm/orders/[id]/packing', 'components/packing-form.jsx', 'app/api/crm/print', 'app/api/crm/shipments/[id]/print', 'lib/crm/label-printer.js', 'src/server.js', 'public']) {
    assert.equal(existsSync(at(route)), false, `${route} should be removed`);
  }
});

test('finance permissions and finance-only roles are gone', () => {
  assert.ok(!PERMISSION_GROUPS.some(([key]) => key === 'finance'));
  assert.ok(!Object.values(ROLE_TEMPLATES).flat().some(permission => permission.startsWith('finance.')));
  assert.deepEqual(Object.keys(ROLE_TEMPLATES), ['admin', 'operations_manager', 'packing_operator', 'support_operator', 'viewer']);
});

test('label printing is gone but courier label files stay', () => {
  assert.ok(!PERMISSION_GROUPS.some(([key]) => key === 'printing'));
  assert.ok(!Object.values(ROLE_TEMPLATES).flat().some(permission => permission.startsWith('printing.')));
  assert.ok(existsSync(at('app/api/crm/shipments/[id]/label-file/route.js')));
  assert.ok(existsSync(at('app/api/crm/orders/[id]/shipping-label/route.js')));
});

test('installation and feedback queues are no longer selectable order statuses', () => {
  for (const status of ['installation_pending', 'feedback_pending']) {
    assert.equal(isValidOrderStatus(status), false);
    assert.ok(!STATUS_FILTERS.some(([value]) => value === status));
  }
  assert.ok(ORDER_STATUSES.includes('delivered'));
});

test('packed is only offered for orders that already have it', () => {
  assert.ok(!selectableOrderStatuses('awaiting_packing').includes('packed'));
  assert.ok(selectableOrderStatuses('packed').includes('packed'));
  assert.equal(isValidOrderStatus('packed'), true);
});

function ordersDb(rows) {
  const calls = { in: [], updates: [] };
  const db = { from(table) {
    let single = false;
    const query = {
      select() { return this; }, neq() { return this; }, order() { return this; }, limit() { return this; }, range() { return this; },
      eq() { return this; }, or() { return this; }, insert() { return this; },
      in(column, values) { if (column === 'internal_status') calls.in.push([...values]); return this; },
      update(patch) { if (table === 'orders') calls.updates.push(patch); return this; },
      single() { single = true; return this; },
      then(resolve) { return Promise.resolve(resolve({ data: table !== 'orders' ? [] : single ? rows[0] : rows, error: null })); }
    };
    return query;
  } };
  return { db, calls };
}

test('orders stored under the retired statuses still show and filter as delivered', async () => {
  const { db, calls } = ordersDb([
    { id: 'a', internal_status: 'installation_pending' },
    { id: 'b', internal_status: 'feedback_pending' },
    { id: 'c', internal_status: 'packed' }
  ]);
  const orders = await loadData(db).listOrders({ status: 'delivered' });
  assert.deepEqual([...orders].map(order => order.internal_status), ['delivered', 'delivered', 'packed']);
  assert.deepEqual(calls.in, [['delivered', 'installation_pending', 'feedback_pending']]);
});

test('editing an already delivered order does not rewrite its shipment status', async () => {
  const stored = { id: 'a', internal_status: 'installation_pending', shipment_status: 'in-transit' };
  const kept = ordersDb([stored]);
  await loadData(kept.db).updateOrder('a', { internal_status: 'delivered', notes: 'x' });
  assert.equal(kept.calls.updates[0].shipment_status, undefined);

  const moved = ordersDb([{ ...stored, internal_status: 'in_transit' }]);
  await loadData(moved.db).updateOrder('a', { internal_status: 'delivered' });
  assert.equal(moved.calls.updates[0].shipment_status, 'delivered');
});
