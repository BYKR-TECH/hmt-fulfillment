import test from 'node:test';
import assert from 'node:assert/strict';
import { isTicketIntakeAuthBypassAllowed } from '../lib/auth-guard.js';
import { createTicketsForLabelledChats, intakeTicket } from '../lib/crm/ticket-intake.js';

const NOW = Date.parse('2027-01-10T10:00:00Z');
const daysAgo = days => new Date(NOW - days * 86400000).toISOString();

/** Just enough of the Supabase client for these lookups. */
function fakeDb(seed = {}) {
  const tables = { customers: [], customer_addresses: [], orders: [], support_tickets: [], support_ticket_events: [], ...seed };
  let next = 100;
  const from = name => {
    const tests = [];
    let change = null;
    let added = null;
    const where = check => { tests.push(check); return query; };
    const pattern = value => new RegExp(`^${value.replace(/\\(.)|([%])|([.*+?^${}()|[\]\\])/g, (_, escaped, wild, special) => wild ? '.*' : `\\${escaped || special}`)}$`, 'i');
    const run = () => {
      if (added) return [added];
      const rows = tables[name].filter(row => tests.every(check => check(row)));
      if (change) rows.forEach(row => Object.assign(row, change));
      return rows.map(row => name === 'orders' ? { ...row, customers: tables.customers.find(customer => customer.id === row.customer_id) || null } : { ...row });
    };
    const query = {
      select: () => query, limit: () => query, order: () => query,
      eq: (key, value) => where(row => row[key] === value),
      neq: (key, value) => where(row => row[key] !== value),
      in: (key, values) => where(row => values.includes(row[key])),
      like: (key, value) => where(row => pattern(value).test(row[key] || '')),
      ilike: (key, value) => where(row => pattern(value).test(row[key] || '')),
      insert: row => { added = { id: `id-${next}`, ticket_number: next, status: 'new', created_at: daysAgo(0), ...row }; next += 1; tables[name].push(added); return query; },
      update: values => { change = values; return query; },
      single: async () => ({ data: run()[0], error: null }),
      maybeSingle: async () => ({ data: run()[0] || null, error: null }),
      then: (resolve, reject) => Promise.resolve({ data: run(), error: null }).then(resolve, reject)
    };
    return query;
  };
  return { from, tables };
}

const seed = () => ({
  customers: [{ id: 'c1', name: 'Test Rider', phone: '+91 90000 00001', email: 'test_rider@example.test' }, { id: 'c2', name: 'Someone Else', phone: '9111100001', email: 'testXrider@example.test' }],
  orders: [
    { id: 'o1', order_number: '90001', source: 'woocommerce', customer_id: 'c1', payment_status: 'PAID', bike_model: 'Himalayan 450', source_created_at: daysAgo(90) },
    { id: 'o2', order_number: '90002', source: 'woocommerce', customer_id: 'c1', payment_status: 'PAID', bike_model: 'Duke 390', source_created_at: daysAgo(10) },
    { id: 'o3', order_number: '90003', source: 'woocommerce', customer_id: 'c2', payment_status: 'PAID', source_created_at: daysAgo(5) }
  ]
});
const report = extra => ({ conversation_id: 50, message_key: '1', issue: 'Cruise engages by itself', issue_type: 'auto_activation', part: 'module', phone: '9000000001', name: 'Rider', channel: 'whatsapp', ...extra });

test('a paid customer’s report becomes an urgent ticket on their newest order, once', async () => {
  const db = fakeDb(seed());
  const first = await intakeTicket(report(), { db, now: NOW });
  assert.equal(first.action, 'created');
  const [ticket] = db.tables.support_tickets;
  assert.equal(ticket.order_id, 'o2');
  assert.equal(ticket.priority, 'urgent');
  assert.equal(ticket.needs_check, false);
  assert.equal(ticket.chatwoot_conversation_id, '50');
  assert.match(db.tables.support_ticket_events.at(-1).body, /2 paid orders/);
  assert.equal((await intakeTicket(report(), { db, now: NOW })).action, 'already_recorded');
  assert.equal(db.tables.support_tickets.length, 1);
});

test('the order number a customer gives picks the order; a stranger’s number needs checking', async () => {
  const db = fakeDb(seed());
  await intakeTicket(report({ order_number: '#90001' }), { db, now: NOW });
  assert.equal(db.tables.support_tickets[0].order_id, 'o1');
  await intakeTicket(report({ conversation_id: 51, phone: '', name: 'Insta Name', order_number: '90003' }), { db, now: NOW });
  const claimed = db.tables.support_tickets[1];
  assert.equal(claimed.order_id, 'o3');
  assert.equal(claimed.needs_check, true);
  assert.equal(claimed.customer_name, 'Insta Name');
});

test('an unknown person still gets a ticket, marked for checking', async () => {
  const db = fakeDb(seed());
  const result = await intakeTicket(report({ phone: '9222200001' }), { db, now: NOW });
  assert.equal(result.needs_check, true);
  assert.equal(db.tables.support_tickets[0].order_id, null);
});

test('email matching does not treat an underscore as a wildcard', async () => {
  const db = fakeDb(seed());
  await intakeTicket(report({ phone: '', email: 'Test_Rider@example.test' }), { db, now: NOW });
  assert.equal(db.tables.support_tickets[0].customer_name, 'Test Rider');
  assert.equal(db.tables.support_tickets[0].order_id, 'o2');
});

test('later reports join the open ticket, from any chat, and can raise its priority', async () => {
  const db = fakeDb({ ...seed(), support_tickets: [{ id: 't1', ticket_number: 1, order_id: 'o1', status: 'in_progress', priority: 'normal', issue_type: 'install_help' }] });
  const result = await intakeTicket(report({ conversation_id: 77 }), { db, now: NOW });
  assert.deepEqual([result.action, result.ticket_id], ['added_to_ticket', 't1']);
  assert.equal(db.tables.support_tickets.length, 1);
  assert.equal(db.tables.support_tickets[0].priority, 'urgent');
});

test('a problem that returns within 14 days reopens; later or different ones start a new ticket', async () => {
  const closed = extra => fakeDb({ ...seed(), support_tickets: [{ id: 't1', ticket_number: 1, order_id: 'o2', status: 'resolved', priority: 'urgent', issue_type: 'auto_activation', resolved_at: daysAgo(3), ...extra }] });
  const back = closed();
  assert.equal((await intakeTicket(report(), { db: back, now: NOW })).action, 'reopened');
  assert.equal(back.tables.support_tickets[0].status, 'in_progress');
  assert.equal(back.tables.support_tickets[0].resolved_at, null);
  assert.equal((await intakeTicket(report(), { db: closed({ resolved_at: daysAgo(20) }), now: NOW })).action, 'created');
  assert.equal((await intakeTicket(report(), { db: closed({ issue_type: 'display' }), now: NOW })).action, 'created');
  const dismissed = closed({ status: 'dismissed' });
  assert.equal((await intakeTicket(report(), { db: dismissed, now: NOW })).action, 'added_to_ticket');
  assert.equal(dismissed.tables.support_tickets[0].status, 'dismissed');
});

test('incomplete reports are refused', async () => {
  assert.equal((await intakeTicket(report({ issue: ' ' }), { db: fakeDb(), now: NOW })).ok, false);
  assert.equal((await intakeTicket(report({ conversation_id: 'x' }), { db: fakeDb(), now: NOW })).ok, false);
});

test('a chat labelled by hand gets one ticket; chats already handled are left alone', async () => {
  const db = fakeDb(seed());
  const chat = (id, content) => ({ id, meta: { sender: { name: 'Rider', phone_number: '+919000000001' } }, last_non_activity_message: { message_type: 0, content } });
  const options = {
    db, now: NOW, env: { CHATWOOT_BASE_URL: 'https://chat.example.test', CHATWOOT_ACCOUNT_ID: '1', CHATWOOT_API_TOKEN: 'x' },
    fetchImpl: async () => new Response(JSON.stringify({ meta: { all_count: 1 }, payload: [chat(60, '<p>Bootloop</p>')] }))
  };
  assert.deepEqual(await createTicketsForLabelledChats(options), { created: 1, errors: [] });
  assert.equal(db.tables.support_tickets[0].issue, 'Bootloop');
  assert.deepEqual(await createTicketsForLabelledChats(options), { created: 0, errors: [] });
});

test('only the shared secret opens the intake route, and only that route', () => {
  const request = (pathname, authorization) => ({ nextUrl: { pathname }, headers: new Headers(authorization ? { authorization } : {}) });
  const route = '/api/integrations/chatwoot/tickets';
  const env = { OPS_TICKET_INTAKE_SECRET: 'secret-1' };
  assert.equal(isTicketIntakeAuthBypassAllowed(request(route, 'Bearer secret-1'), env), true);
  assert.equal(isTicketIntakeAuthBypassAllowed(request(route, 'Bearer secret-2'), env), false);
  assert.equal(isTicketIntakeAuthBypassAllowed(request('/api/crm/tickets', 'Bearer secret-1'), env), false);
  assert.equal(isTicketIntakeAuthBypassAllowed(request(route, 'Bearer '), {}), false);
});
