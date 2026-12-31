import { ISSUE_TYPES, TICKET_PARTS, chatNumber, defaultPriority, inferIssueType, isClosed, outranks, ticketChanges } from './ticket-rules.js';
import { ORDER_COLUMNS, addEvent, database, fail, findOrderByNumber, isPaidTicketOrder } from './tickets.js';
import { fetchLabelledConversations } from './urgent-delivery.js';

/** Agents add this label in Chatwoot to raise a ticket by hand; the bot adds it once a ticket exists. */
export const TECHNICAL_ISSUE_LABEL = 'technical-issue';
const REOPEN_MS = 14 * 24 * 60 * 60 * 1000;
const ACTOR = { full_name: 'Chatwoot' };

const text = (value, limit) => String(value ?? '').trim().slice(0, limit);
const lastTen = value => {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
};
const lower = value => String(value || '').trim().toLowerCase();

function belongsTo(contact, row) {
  const phone = lastTen(contact.phone);
  const email = lower(contact.email);
  return Boolean((phone && lastTen(row?.phone) === phone) || (email && lower(row?.email) === email));
}

/** Paid orders of the person in the chat, newest first. */
async function paidOrdersForContact(db, contact) {
  const phone = lastTen(contact.phone);
  const email = lower(contact.email);
  const customerIds = new Set();
  const addressIds = new Set();
  // Stored phones may contain spaces, so narrow on the last digits and compare in full here.
  for (const [table, ids] of [['customers', customerIds], ['customer_addresses', addressIds]]) {
    if (!phone) continue;
    const { data, error } = await db.from(table).select('id,phone').ilike('phone', `%${phone.slice(-4)}`).limit(1000);
    fail(error, 'look up the customer');
    for (const row of data || []) if (lastTen(row.phone) === phone) ids.add(row.id);
  }
  if (email) {
    // Escape LIKE wildcards: an underscore is common in email addresses.
    const { data, error } = await db.from('customers').select('id,email').ilike('email', email.replace(/[\\%_]/g, '\\$&')).limit(1000);
    fail(error, 'look up the customer');
    for (const row of data || []) if (lower(row.email) === email) customerIds.add(row.id);
  }
  const orders = new Map();
  for (const [column, ids] of [['customer_id', customerIds], ['shipping_address_id', addressIds]]) {
    const wanted = [...ids];
    for (let start = 0; start < wanted.length; start += 100) {
      const { data, error } = await db.from('orders').select(`${ORDER_COLUMNS},source_created_at`).in(column, wanted.slice(start, start + 100)).neq('source', 'merged');
      fail(error, 'look up the customer’s orders');
      for (const order of data || []) if (isPaidTicketOrder(order)) orders.set(order.id, order);
    }
  }
  return [...orders.values()].sort((a, b) => (Date.parse(b.source_created_at) || 0) - (Date.parse(a.source_created_at) || 0));
}

async function matchCustomer(db, input) {
  const orders = await paidOrdersForContact(db, input);
  if (input.order_number) {
    const owned = orders.find(order => [order.order_number, order.external_order_id].includes(input.order_number));
    if (owned) return { order: owned, orders, confirmed: true };
    const { order } = await findOrderByNumber(db, input.order_number);
    // A number typed by someone we cannot tie to that order is a claim to check.
    if (isPaidTicketOrder(order)) return { order, orders: [...orders, order], confirmed: belongsTo(input, order.customers) };
  }
  return { order: orders[0] || null, orders, confirmed: orders.length > 0 };
}

async function relatedTickets(db, conversationId, orders) {
  const found = new Map();
  const add = ({ data, error }) => {
    fail(error, 'look up existing tickets');
    for (const ticket of data || []) found.set(ticket.id, ticket);
  };
  add(await db.from('support_tickets').select('*').eq('chatwoot_conversation_id', conversationId));
  const ids = orders.map(order => order.id).slice(0, 100);
  if (ids.length) add(await db.from('support_tickets').select('*').in('order_id', ids));
  return [...found.values()].sort((a, b) => Number(b.ticket_number) - Number(a.ticket_number));
}

function newestFor(tickets, conversationId) {
  return tickets.find(ticket => ticket.chatwoot_conversation_id === conversationId) || tickets[0] || null;
}

/**
 * Turn a technical issue reported in Chatwoot into a ticket: join the
 * customer's open one, reopen one closed recently for the same problem, or
 * create a new one. Safe to call again with the same message.
 */
export async function intakeTicket(raw, options = {}) {
  const db = database(options.db);
  const now = options.now || Date.now();
  const conversationId = chatNumber(raw?.conversation_id);
  const messageKey = text(raw?.message_key, 80);
  const issue = text(raw?.issue, 2000);
  if (!conversationId || !messageKey || !issue) return { ok: false, error: 'conversation_id, message_key and issue are required.' };
  const input = {
    phone: text(raw.phone, 40), email: text(raw.email, 200), name: text(raw.name, 200), message: text(raw.message, 3000),
    order_number: text(raw.order_number, 60).replace(/^#/, ''), bike_model: text(raw.bike_model, 200), channel: text(raw.channel, 40)
  };
  const issueType = ISSUE_TYPES.some(([key]) => key === raw.issue_type) ? raw.issue_type : inferIssueType(`${issue} ${input.message}`);
  const part = TICKET_PARTS.some(([key]) => key === raw.part) ? raw.part : 'other';
  const externalKey = `chatwoot:${conversationId}:${messageKey}`;

  const seen = await db.from('support_ticket_events').select('ticket_id').eq('external_key', externalKey).maybeSingle();
  fail(seen.error, 'check earlier reports');
  if (seen.data) return { ok: true, action: 'already_recorded', ticket_id: seen.data.ticket_id };

  const match = await matchCustomer(db, input);
  const tickets = await relatedTickets(db, conversationId, match.confirmed ? match.orders : []);
  const open = newestFor(tickets.filter(ticket => !isClosed(ticket)), conversationId);
  const recent = newestFor(tickets.filter(ticket => isClosed(ticket) && ticket.issue_type === issueType && now - (Date.parse(ticket.resolved_at) || 0) < REOPEN_MS), conversationId);
  const existing = open || recent;

  const note = {
    event_type: 'note',
    external_key: externalKey,
    body: [
      `Reported in ${input.channel || 'Chatwoot'}, chat ${conversationId}: ${issue}`,
      input.message ? `Customer wrote:\n${input.message}` : '',
      !existing && match.confirmed && match.orders.length > 1 ? `This customer has ${match.orders.length} paid orders (${match.orders.slice(0, 5).map(order => order.order_number || order.external_order_id).join(', ')}). Check that the linked one is right.` : ''
    ].filter(Boolean).join('\n\n')
  };

  if (existing) {
    const changes = {};
    if (existing.status === 'resolved') Object.assign(changes, { status: 'in_progress', resolved_at: null });
    // A dismissed report stays dismissed: the team already judged this problem.
    if (existing.status !== 'dismissed') {
      const priority = defaultPriority(issueType);
      if (outranks(priority, existing.priority)) changes.priority = priority;
      if (existing.needs_check && match.confirmed) {
        Object.assign(changes, { needs_check: false, order_id: match.order.id, order_number: match.order.order_number || match.order.external_order_id });
      }
    }
    if (Object.keys(changes).length) {
      const { error } = await db.from('support_tickets').update({ ...changes, updated_at: new Date(now).toISOString() }).eq('id', existing.id);
      fail(error, 'update the ticket');
      await addEvent(db, existing.id, { event_type: 'changed', changes: ticketChanges(existing, changes) }, ACTOR);
    }
    await addEvent(db, existing.id, note, ACTOR);
    return { ok: true, action: changes.status ? 'reopened' : 'added_to_ticket', ticket_id: existing.id, ticket_number: existing.ticket_number };
  }

  const customer = match.confirmed ? match.order?.customers : null;
  const { data: ticket, error } = await db.from('support_tickets').insert({
    source: 'chatwoot',
    chatwoot_conversation_id: conversationId,
    order_id: match.order?.id || null,
    order_number: match.order?.order_number || match.order?.external_order_id || input.order_number || null,
    // Until the match is confirmed, show who is in the chat, not who owns the order.
    customer_name: customer?.name || input.name || null,
    phone: input.phone || customer?.phone || null,
    email: input.email || customer?.email || null,
    bike_model: input.bike_model || (match.confirmed ? match.order?.bike_model : null) || null,
    part, issue, issue_type: issueType, priority: defaultPriority(issueType),
    needs_check: !match.confirmed,
    reported_at: Number.isFinite(Date.parse(raw.reported_at)) ? new Date(raw.reported_at).toISOString() : new Date(now).toISOString()
  }).select('id,ticket_number').single();
  // Another report for this chat won the race; the caller's retry joins that ticket.
  if (error?.code === '23505') return { ok: false, status: 409, error: 'A ticket for this chat was just created. Try again.' };
  fail(error, 'create the ticket');
  await addEvent(db, ticket.id, { event_type: 'created' }, ACTOR);
  await addEvent(db, ticket.id, note, ACTOR);
  return { ok: true, action: 'created', ticket_id: ticket.id, ticket_number: ticket.ticket_number, needs_check: !match.confirmed };
}

/** Tickets for chats an agent labelled by hand. Chats that already reached a ticket are left alone. */
export async function createTicketsForLabelledChats(options = {}) {
  const db = database(options.db);
  const conversations = await fetchLabelledConversations(TECHNICAL_ISSUE_LABEL, 'Ticket label sync', options);
  const result = { created: 0, errors: [] };
  for (const conversation of conversations) {
    const id = chatNumber(conversation.id ?? conversation.display_id);
    if (!id) continue;
    try {
      const [ticket, event] = await Promise.all([
        db.from('support_tickets').select('id').eq('chatwoot_conversation_id', id).limit(1),
        db.from('support_ticket_events').select('id').like('external_key', `chatwoot:${id}:%`).limit(1)
      ]);
      fail(ticket.error, 'look up tickets');
      fail(event.error, 'look up ticket history');
      if (ticket.data.length || event.data.length) continue;
      const sender = conversation.meta?.sender || {};
      const last = conversation.last_non_activity_message || {};
      const words = [0, 'incoming'].includes(last.message_type) ? text(String(last.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), 2000) : '';
      const outcome = await intakeTicket({
        conversation_id: id, message_key: 'label', issue: words || 'Marked as a technical issue in Chatwoot. Open the chat for details.',
        phone: sender.phone_number, email: sender.email, name: sender.name
      }, { ...options, db });
      if (!outcome.ok) throw new Error(outcome.error);
      if (outcome.action === 'created') result.created += 1;
    } catch (error) {
      result.errors.push(`Ticket for chat ${id}: ${error.message}`);
    }
  }
  return result;
}
