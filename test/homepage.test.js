import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const { transformSync } = require('next/dist/build/swc');

// Render the actual route with controlled data and synchronous boundary doubles.
// No production database, session, or shipment side effects are involved.
async function renderHomepage({ orders = [], withTrend = true } = {}) {
  const summary = {
    newOrders: 7, shipmentsToBook: 5, pickupPending: 4,
    deliveredToday: 3, inTransit: 9, outForDelivery: 8, openIssues: 0, failedPickups: 2, rtoCount: 1,
    ...(withTrend ? { dailyOrders: [{ date: '2026-10-27', orders: 2, revenue: 25998 }, { date: '2026-10-28', orders: 1, revenue: 12999 }] } : {})
  };
  const mocks = {
    'next/link': { default: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children), __esModule: true },
    '@/components/app-shell': { AppShell: ({ children }) => React.createElement('main', null, children) },
    '@/components/dashboard/queue-stats': { QueueStats: ({ stats }) => stats.map(stat => React.createElement('a', { key: stat.label, href: stat.href }, React.createElement('span', null, stat.label), React.createElement('strong', null, stat.value))) },
    '@/components/dashboard/orders-chart': { OrdersChart: ({ data }) => React.createElement('figure', null, `orders-chart:${data.length}`) },
    '@/components/dashboard/revenue-chart': { RevenueChart: ({ data }) => React.createElement('figure', null, `revenue-chart:${data.length}`) },
    '@/components/dashboard/recent-orders': { RecentOrders: ({ orders }) => React.createElement('section', null, orders.map(order => React.createElement('span', { key: order.id }, order.order_number))) },
    '@/components/dashboard/needs-attention': { NeedsAttention: ({ items }) => items.map(item => React.createElement('a', { key: item.label, href: item.href }, `${item.label}=${item.count}`)) },
    '@/components/dashboard/delivery-progress': { DeliveryProgress: ({ items }) => items.map(item => React.createElement('p', { key: item.label }, `${item.label}=${item.value}`)) },
    '@/lib/crm/tickets': { openTicketCounts: async () => ({ open: 6, urgent: 2 }) },
    '@/lib/crm/data': {
      getDashboardSummary: async () => summary,
      listOrders: async options => { assert.deepEqual(JSON.parse(JSON.stringify(options)), { limit: 8 }); return orders; }
    }
  };
  const { code } = transformSync(readFileSync(new URL('../app/page.jsx', import.meta.url), 'utf8'), {
    filename: 'page.jsx', jsc: { parser: { syntax: 'ecmascript', jsx: true }, transform: { react: { runtime: 'automatic' } }, target: 'es2022' },
    module: { type: 'commonjs' }
  });
  const exports = {};
  runInNewContext(code, { exports, require: name => mocks[name] || require(name) });
  return renderToStaticMarkup(await exports.default());
}

test('home route renders the operations dashboard and operational links', async () => {
  const html = await renderHomepage({
    orders: [{ id: 'order-1', order_number: 'TEST-10587' }]
  });
  for (const text of ['Operations command center', 'Shipments to book', 'Pickup pending', 'Open issues', 'TEST-10587']) assert.ok(html.includes(text), `Missing ${text}`);
  assert.doesNotMatch(html, /pack/i);
  assert.match(html, /Shipments to book<\/span><strong>5<\/strong>/);
  assert.match(html, /href="\/tickets\?priority=urgent">Urgent tickets=2/);
  assert.match(html, /href="\/tickets">Open tickets=6/);
  assert.match(html, /Failed deliveries=2/);
  assert.match(html, /Returns \(RTO\)=1/);
  assert.match(html, /Delivered today=3/);
  assert.match(html, /In transit<\/span><strong>9<\/strong>/);
  assert.match(html, /Out for delivery=8/);
  assert.match(html, /orders-chart:2/);
  for (const path of ['/shipments', '/pickup']) assert.ok(html.includes(`href="${path}"`), `Missing link ${path}`);
  assert.match(html, /action="\/orders"/);
  assert.match(html, /name="q"/);
  assert.doesNotMatch(html, /mongersmint|Book my demo/i);
});

test('home route renders with an empty queue and no trend data', async () => {
  const html = await renderHomepage({ withTrend: false });
  assert.match(html, /Operations command center/);
  assert.match(html, /orders-chart:0/);
  assert.doesNotMatch(html, /Urgent tasks|Task list|href="\/tasks"/);
  assert.doesNotMatch(html, /mongersmint|undefined|NaN/i);
});
