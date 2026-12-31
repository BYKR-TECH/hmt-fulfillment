import { createServiceClient } from '../supabase/server.js';
import { chatwootConfig } from './chatwoot.js';

/** Chatwoot label the support bot (or an agent) puts on "I need it sooner" chats. */
export const URGENT_DELIVERY_LABEL = 'urgent-delivery';
/** Order tag Ops uses to badge and sort those orders. */
export const URGENT_DELIVERY_TAG = 'urgent-delivery';

/** Orders that have not left the warehouse yet, so speeding them up still helps. */
export const PRE_DISPATCH_STATUSES = [
  'new',
  'details_verified',
  'replacement_required',
  'awaiting_packing',
  'packed',
  'shipment_booked',
  'pickup_pending',
  'pending_international'
];

const MAX_PAGES = 20;

/**
 * Conversations labelled urgent-delivery in Chatwoot, newest activity first.
 * @returns {Promise<Array<{conversationId:number,status:string,name:string,phone:string,email:string,lastMessage:string,lastActivityAt:string|null,url:string}>>}
 */
export async function fetchUrgentDeliveryRequests(options = {}) {
  const conversations = await fetchLabelledConversations(URGENT_DELIVERY_LABEL, 'Urgent delivery list', options);
  const config = chatwootConfig(options.env);
  return conversations
    .map(conversation => toRequest(conversation, config))
    .sort((a, b) => Date.parse(b.lastActivityAt || 0) - Date.parse(a.lastActivityAt || 0));
}

/** Every Chatwoot conversation carrying a label. */
export async function fetchLabelledConversations(label, purpose, options = {}) {
  const config = chatwootConfig(options.env);
  if (!config.baseUrl || !config.accountId || !config.token) {
    throw new Error(`${purpose} needs CHATWOOT_BASE_URL, CHATWOOT_ACCOUNT_ID, and CHATWOOT_API_TOKEN.`);
  }
  const fetchImpl = options.fetchImpl || fetch;
  const conversations = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const url = new URL(`${config.baseUrl}/api/v1/accounts/${encodeURIComponent(config.accountId)}/conversations/filter`);
    url.searchParams.set('page', String(page));
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'api-access-token': config.token, 'Content-Type': 'application/json' },
      // A hung Chatwoot must not stall the Packing page or the automation run.
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        payload: [{ attribute_key: 'labels', filter_operator: 'equal_to', values: [label], query_operator: null }]
      })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`Chatwoot ${label} filter failed (${response.status}): ${JSON.stringify(payload)}`);
    const batch = payload.payload || payload.data?.payload || [];
    conversations.push(...batch);
    const total = Number(payload.meta?.all_count ?? payload.data?.meta?.all_count) || 0;
    if (!batch.length || (total > 0 && conversations.length >= total)) break;
  }
  return conversations;
}

function toRequest(conversation, config) {
  const sender = conversation.meta?.sender || {};
  const id = Number(conversation.id ?? conversation.display_id);
  const last = conversation.last_non_activity_message || {};
  const activity = conversation.last_activity_at || conversation.timestamp || last.created_at;
  // The bot saves the exact message that asked for faster delivery; older chats
  // fall back to the latest message in the conversation.
  const attributes = conversation.custom_attributes || {};
  const askedText = attributes.urgent_delivery_message || '';
  const askedAt = attributes.urgent_delivery_at ? Date.parse(attributes.urgent_delivery_at) / 1000 : 0;
  const when = askedText && askedAt ? askedAt : activity;
  return {
    conversationId: id,
    status: conversation.status || '',
    name: sender.name || '',
    phone: sender.phone_number || '',
    email: sender.email || '',
    lastMessage: String(askedText || last.content || '').replace(/\s+/g, ' ').trim().slice(0, 280),
    isRequestMessage: Boolean(askedText),
    lastActivityAt: when ? new Date(Number(when) * 1000).toISOString() : null,
    url: `${config.baseUrl}/app/accounts/${config.accountId}/conversations/${id}`
  };
}

function lastTenDigits(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

function lowerEmail(value) {
  return String(value || '').trim().toLowerCase();
}

/**
 * Attach each request to the customer's not-yet-dispatched orders: the order
 * already linked to that Chatwoot conversation, else same phone, else same email.
 */
export function matchUrgentRequestsToOrders(requests, orders) {
  return requests.map(request => {
    const phone = lastTenDigits(request.phone);
    const email = lowerEmail(request.email);
    const matches = orders.filter(order => {
      if (Number(order.chatwoot_conversation_id) === request.conversationId) return true;
      const phones = [order.customer_phone, order.shipping_phone, order.billing_phone].map(lastTenDigits);
      if (phone && phones.includes(phone)) return true;
      return Boolean(email && lowerEmail(order.customer_email) === email);
    });
    return { ...request, orders: matches };
  });
}

async function listPreDispatchOrders(db) {
  const { data, error } = await db
    .from('orders')
    .select(`
      id, order_number, external_order_id, source, internal_status, source_created_at, tags, chatwoot_conversation_id,
      customers(name, email, phone),
      shipping_address:customer_addresses!orders_shipping_address_id_fkey(phone),
      billing_address:customer_addresses!orders_billing_address_id_fkey(phone)
    `)
    .neq('source', 'merged')
    .in('internal_status', PRE_DISPATCH_STATUSES)
    .limit(2000);
  if (error) throw new Error(`Could not load open orders: ${error.message}`);
  return (data || []).map(row => ({
    id: row.id,
    order_number: row.order_number || row.external_order_id,
    source: row.source,
    internal_status: row.internal_status,
    order_date: row.source_created_at,
    tags: row.tags || [],
    chatwoot_conversation_id: row.chatwoot_conversation_id,
    customer_name: row.customers?.name || '',
    customer_phone: row.customers?.phone || '',
    customer_email: row.customers?.email || '',
    shipping_phone: row.shipping_address?.phone || '',
    billing_phone: row.billing_address?.phone || ''
  }));
}

/**
 * Everything the Need it sooner page shows: every urgent request with its open
 * orders. With syncTags, also brings the order badges up to date right away.
 * Never throws, so a Chatwoot outage only hides this list.
 */
export async function getUrgentDeliveryBoard(options = {}) {
  const db = options.db || createServiceClient();
  try {
    const requests = await fetchUrgentDeliveryRequests(options);
    const orders = db ? await listPreDispatchOrders(db) : [];
    const matched = matchUrgentRequestsToOrders(requests, orders);
    let tagError = '';
    if (options.syncTags && db) {
      const result = await applyUrgentDeliveryTags(db, orders, matched);
      if (!result.ok) tagError = `Could not update order badges: ${result.errors.join('; ')}`;
    }
    return { requests: matched, error: tagError };
  } catch (error) {
    return { requests: [], error: error.message };
  }
}

/**
 * Keep the urgent-delivery tag on exactly the open orders whose customer has an
 * urgent-delivery chat, so the badge and packing order follow Chatwoot.
 */
export async function syncUrgentDeliveryTags(options = {}) {
  const db = options.db || createServiceClient();
  if (!db) return { ok: false, error: 'Supabase service client is not configured.', tagged: 0, untagged: 0 };
  const requests = await fetchUrgentDeliveryRequests(options);
  const orders = await listPreDispatchOrders(db);
  const result = await applyUrgentDeliveryTags(db, orders, matchUrgentRequestsToOrders(requests, orders));
  return { ...result, requests: requests.length };
}

async function applyUrgentDeliveryTags(db, orders, matchedRequests) {
  const wanted = new Set(matchedRequests.flatMap(request => request.orders.map(order => order.id)));
  let tagged = 0;
  let untagged = 0;
  const errors = [];
  for (const order of orders) {
    const has = order.tags.includes(URGENT_DELIVERY_TAG);
    const want = wanted.has(order.id);
    if (has === want) continue;
    const tags = want ? [...order.tags, URGENT_DELIVERY_TAG] : order.tags.filter(tag => tag !== URGENT_DELIVERY_TAG);
    const { error } = await db.from('orders').update({ tags }).eq('id', order.id);
    if (error) errors.push(`${order.order_number}: ${error.message}`);
    else if (want) tagged += 1;
    else untagged += 1;
  }
  return { ok: !errors.length, tagged, untagged, errors };
}

/** Badge only while it can still be sped up; shipped orders keep the tag harmlessly. */
export function isUrgentDeliveryOrder(order) {
  return Array.isArray(order?.tags) &&
    order.tags.includes(URGENT_DELIVERY_TAG) &&
    PRE_DISPATCH_STATUSES.includes(order.internal_status);
}
