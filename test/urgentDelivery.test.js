import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fetchUrgentDeliveryRequests,
  isUrgentDeliveryOrder,
  matchUrgentRequestsToOrders,
  syncUrgentDeliveryTags
} from '../lib/crm/urgent-delivery.js';

const env = { CHATWOOT_BASE_URL: 'https://chat.example.test/', CHATWOOT_ACCOUNT_ID: '7', CHATWOOT_API_TOKEN: 'token' };

function chatwootFetch(conversations, calls = []) {
  return async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ meta: { all_count: conversations.length }, payload: conversations }), { status: 200 });
  };
}

const conversation = {
  id: 41,
  status: 'open',
  last_activity_at: 1765000000,
  meta: { sender: { name: 'Arjun', phone_number: '+91 98765 43210', email: 'Arjun@Example.com' } },
  last_non_activity_message: { content: 'Need it  by Friday please' }
};

test('reads urgent-delivery conversations from Chatwoot with a link back to the chat', async () => {
  const calls = [];
  const [request] = await fetchUrgentDeliveryRequests({ env, fetchImpl: chatwootFetch([conversation], calls) });
  assert.equal(calls[0].url, 'https://chat.example.test/api/v1/accounts/7/conversations/filter?page=1');
  assert.deepEqual(calls[0].body.payload[0].values, ['urgent-delivery']);
  assert.equal(request.conversationId, 41);
  assert.equal(request.lastMessage, 'Need it by Friday please');
  assert.equal(request.url, 'https://chat.example.test/app/accounts/7/conversations/41');
});

test('matches requests to open orders by linked chat, phone or email', () => {
  const request = { conversationId: 41, phone: '+91 98765 43210', email: 'arjun@example.com' };
  const orders = [
    { id: 'linked', chatwoot_conversation_id: 41 },
    { id: 'phone', customer_phone: '9876543210' },
    { id: 'shipping-phone', shipping_phone: '919876543210' },
    { id: 'email', customer_email: 'ARJUN@example.com' },
    { id: 'someone-else', customer_phone: '9000000000', customer_email: 'other@example.com' }
  ];
  const [matched] = matchUrgentRequestsToOrders([request], orders);
  assert.deepEqual(matched.orders.map(order => order.id), ['linked', 'phone', 'shipping-phone', 'email']);
});

test('does not match on a missing phone or email', () => {
  const [matched] = matchUrgentRequestsToOrders([{ conversationId: 1, phone: '', email: '' }], [{ id: 'x', customer_phone: '', customer_email: '' }]);
  assert.deepEqual(matched.orders, []);
});

test('badges only orders that have not been dispatched', () => {
  assert.equal(isUrgentDeliveryOrder({ tags: ['urgent-delivery'], internal_status: 'awaiting_packing' }), true);
  assert.equal(isUrgentDeliveryOrder({ tags: ['urgent-delivery'], internal_status: 'in_transit' }), false);
  assert.equal(isUrgentDeliveryOrder({ tags: [], internal_status: 'awaiting_packing' }), false);
});

test('tags matched open orders and untags orders whose chat lost the label', async () => {
  const rows = [
    { id: 'a', order_number: 'A', internal_status: 'awaiting_packing', tags: ['wix'], customers: { phone: '9876543210' } },
    { id: 'b', order_number: 'B', internal_status: 'packed', tags: ['urgent-delivery'], customers: { phone: '9000000000' } }
  ];
  const updates = [];
  const db = {
    from: () => {
      const chain = {
        select: () => chain,
        neq: () => chain,
        in: () => chain,
        limit: async () => ({ data: rows, error: null }),
        update: values => ({ eq: async (_column, id) => { updates.push({ id, tags: values.tags }); return { error: null }; } })
      };
      return chain;
    }
  };
  const result = await syncUrgentDeliveryTags({ env, db, fetchImpl: chatwootFetch([conversation]) });
  assert.equal(result.ok, true);
  assert.deepEqual(updates, [
    { id: 'a', tags: ['wix', 'urgent-delivery'] },
    { id: 'b', tags: [] }
  ]);
});

test('shows the message the bot saved as the request, not the latest message', async () => {
  const saved = {
    ...conversation,
    custom_attributes: { urgent_delivery_message: 'I need it urgently', urgent_delivery_at: '2026-12-07T13:00:00.000Z' },
    last_non_activity_message: { content: 'Refer a friend with code ABC' }
  };
  const [request] = await fetchUrgentDeliveryRequests({ env, fetchImpl: chatwootFetch([saved]) });
  assert.equal(request.lastMessage, 'I need it urgently');
  assert.equal(request.isRequestMessage, true);
  assert.equal(request.lastActivityAt, '2026-12-07T13:00:00.000Z');
});
