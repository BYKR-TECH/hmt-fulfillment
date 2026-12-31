import { createServiceClient } from '../supabase/server.js';
import {
  cleanTicketInput, closeBlocker, compareTickets, defaultPriority, inferIssueType, isUuid,
  isClosed, shipmentLeg, ticketChanges, withLiveLegs
} from './ticket-rules.js';

const PAGE = 1000;
export const ORDER_COLUMNS = 'id,order_number,external_order_id,source,bike_model,payment_status,internal_status,chatwoot_conversation_id,customers(name,phone,email)';
const SHIPMENT_COLUMNS = 'id,order_id,waybill,status,shipment_type,direction,courier_code,tracking_url,created_at';
const PAID = new Set(['PAID', 'APPROVED', 'PARTIALLY_REFUNDED', 'FULLY_REFUNDED']);

export function database(db) {
  const client = db || createServiceClient();
  if (!client) throw new Error('The Ops database is not configured.');
  return client;
}

export function fail(error, action) {
  if (error) throw new Error(`Could not ${action}: ${error.message}`);
}

async function shipmentsForAwbs(db, awbs) {
  const wanted = [...new Set(awbs.map(awb => String(awb || '').trim()).filter(Boolean))];
  const rows = [];
  for (let start = 0; start < wanted.length; start += 100) {
    const { data, error } = await db.from('shipments').select(SHIPMENT_COLUMNS).in('waybill', wanted.slice(start, start + 100));
    fail(error, 'load ticket shipments');
    rows.push(...(data || []));
  }
  return rows;
}

export async function listTickets(options = {}) {
  const db = database(options.db);
  const tickets = [];
  for (let from = 0; ; from += PAGE) {
    let query = db.from('support_tickets').select('*, assignee:users!support_tickets_assigned_user_id_fkey(id,full_name,email)');
    if (options.orderId) query = query.eq('order_id', options.orderId);
    const { data, error } = await query.order('ticket_number').range(from, from + PAGE - 1);
    fail(error, 'load tickets');
    tickets.push(...(data || []));
    if ((data || []).length < PAGE) break;
  }
  const shipments = await shipmentsForAwbs(db, tickets.flatMap(ticket => [ticket.replacement_awb, ticket.return_awb]));
  return tickets.map(ticket => withLiveLegs(ticket, shipments)).sort(compareTickets);
}

/** Dashboard and order pages must keep working if tickets cannot be read. */
export async function openTicketCounts(options = {}) {
  try {
    const { data, error } = await database(options.db).from('support_tickets').select('priority').neq('status', 'resolved').neq('status', 'dismissed').limit(PAGE);
    if (error) return null;
    return { open: data.length, urgent: data.filter(ticket => ticket.priority === 'urgent').length };
  } catch {
    return null;
  }
}

export async function ticketsForOrder(orderId, options = {}) {
  try {
    return await listTickets({ ...options, orderId });
  } catch {
    return null;
  }
}

export async function listAssignees(options = {}) {
  const { data, error } = await database(options.db).from('users').select('id,full_name,email').eq('active', true).order('full_name');
  fail(error, 'load the team');
  return data || [];
}

export async function getTicket(id, options = {}) {
  if (!isUuid(id)) return null;
  const db = database(options.db);
  const { data: ticket, error } = await db.from('support_tickets').select('*').eq('id', id).maybeSingle();
  fail(error, 'load the ticket');
  if (!ticket) return null;
  const [events, order, orderShipments, awbShipments] = await Promise.all([
    db.from('support_ticket_events').select('*').eq('ticket_id', id).order('created_at', { ascending: false }),
    ticket.order_id ? db.from('orders').select(ORDER_COLUMNS).eq('id', ticket.order_id).maybeSingle() : { data: null },
    ticket.order_id ? db.from('shipments').select(SHIPMENT_COLUMNS).eq('order_id', ticket.order_id).order('created_at', { ascending: false }) : { data: [] },
    shipmentsForAwbs(db, [ticket.replacement_awb, ticket.return_awb])
  ]);
  fail(events.error, 'load ticket history');
  fail(order.error, 'load the order');
  fail(orderShipments.error, 'load shipments');
  const shipments = orderShipments.data || [];
  return {
    ticket: withLiveLegs(ticket, awbShipments),
    events: events.data || [],
    order: order.data || null,
    shipments: shipments.filter(shipment => shipment.waybill && shipmentLeg(shipment))
  };
}

export function isPaidTicketOrder(order) {
  return PAID.has(String(order?.payment_status || '').toUpperCase());
}

/** The order a number refers to. More than one match is reported, never guessed. */
export async function findOrderByNumber(db, number) {
  const wanted = String(number || '').trim().replace(/^#/, '');
  if (!wanted) return { order: null };
  const found = new Map();
  for (const column of ['order_number', 'external_order_id']) {
    const { data, error } = await db.from('orders').select(ORDER_COLUMNS).eq(column, wanted).neq('source', 'merged').limit(3);
    fail(error, 'look up the order');
    for (const order of data || []) found.set(order.id, order);
    // An internal ID must not compete with the number customers actually quote.
    if (found.size) break;
  }
  return found.size > 1 ? { order: null, ambiguous: true } : { order: [...found.values()][0] || null };
}

export async function getOrderForTicket(id, options = {}) {
  if (!isUuid(id)) return null;
  const { data, error } = await database(options.db).from('orders').select(ORDER_COLUMNS).eq('id', id).neq('source', 'merged').maybeSingle();
  fail(error, 'load the order');
  return data || null;
}

export async function addEvent(db, ticketId, event, actor) {
  const { error } = await db.from('support_ticket_events').insert({
    ticket_id: ticketId, ...event, actor_user_id: actor?.id || null, actor_name: actor?.full_name || actor?.email || null
  });
  fail(error, 'save ticket history');
}

export async function createTicket(input, actor = null, options = {}) {
  const db = database(options.db);
  const { values, error: invalid } = cleanTicketInput(input);
  if (invalid) return { ok: false, error: invalid };
  if (!values.issue) return { ok: false, error: 'Describe the issue.' };

  let order = null;
  if (input.order_id) {
    order = await getOrderForTicket(input.order_id, { db });
    if (!order) return { ok: false, error: 'That order no longer exists.' };
  } else if (values.order_number) {
    const match = await findOrderByNumber(db, values.order_number);
    if (match.ambiguous) return { ok: false, error: `More than one order is numbered ${values.order_number}. Open the right order and use New ticket there.` };
    order = match.order;
  }

  if (order && input.allow_duplicate !== 'on' && input.allow_duplicate !== true) {
    const { data, error } = await db.from('support_tickets').select('id,ticket_number').eq('order_id', order.id).neq('status', 'resolved').neq('status', 'dismissed').limit(1);
    fail(error, 'check for an open ticket');
    if (data?.length) return { ok: false, duplicate: data[0], error: `Ticket #${data[0].ticket_number} is already open for this order.` };
  }

  const issueType = values.issue_type || inferIssueType(values.issue);
  const row = {
    ...values,
    order_id: order?.id || null,
    order_number: order?.order_number || order?.external_order_id || values.order_number || null,
    customer_name: values.customer_name || order?.customers?.name || null,
    phone: values.phone || order?.customers?.phone || null,
    email: values.email || order?.customers?.email || null,
    bike_model: values.bike_model || order?.bike_model || null,
    chatwoot_conversation_id: values.chatwoot_conversation_id || order?.chatwoot_conversation_id || null,
    issue_type: issueType,
    priority: values.priority || defaultPriority(issueType),
    status: 'new',
    created_by: actor?.id || null
  };
  const { data, error } = await db.from('support_tickets').insert(row).select('id,ticket_number').single();
  fail(error, 'create the ticket');
  await addEvent(db, data.id, { event_type: 'created' }, actor);
  return { ok: true, ticket: data, linked: Boolean(order) };
}

export async function updateTicket(id, input, actor = null, options = {}) {
  const db = database(options.db);
  if (!isUuid(id)) return { ok: false, status: 404, error: 'Ticket not found.' };
  const { values, error: invalid } = cleanTicketInput(input);
  if (invalid) return { ok: false, error: invalid };
  const { data: before, error: loadError } = await db.from('support_tickets').select('*').eq('id', id).maybeSingle();
  fail(loadError, 'load the ticket');
  if (!before) return { ok: false, status: 404, error: 'Ticket not found.' };
  if (input.expected_updated_at && input.expected_updated_at !== before.updated_at) {
    return { ok: false, status: 409, error: 'Someone else changed this ticket. Reload the page and try again.' };
  }

  const next = { ...values };
  if ('order_number' in values && values.order_number !== before.order_number) {
    const match = await findOrderByNumber(db, values.order_number);
    if (match.ambiguous) return { ok: false, error: `More than one order is numbered ${values.order_number}.` };
    next.order_id = match.order?.id || null;
    // Linking a paid order answers the question the check was raised for.
    if (isPaidTicketOrder(match.order)) next.needs_check = false;
  }

  const merged = { ...before, ...next };
  const effective = withLiveLegs(merged, await shipmentsForAwbs(db, [merged.replacement_awb, merged.return_awb]));
  if (merged.status === 'resolved') {
    const blocker = closeBlocker(effective);
    if (blocker) return { ok: false, error: blocker };
    // Closing settles anything nobody decided on.
    if (effective.replacement_status === 'undecided') next.replacement_status = 'not_necessary';
    if (effective.return_status === 'undecided') next.return_status = 'not_necessary';
  }
  if (isClosed(merged) && !isClosed(before)) next.resolved_at = new Date().toISOString();
  if (!isClosed(merged) && isClosed(before)) next.resolved_at = null;

  const changes = ticketChanges(before, next);
  if (!changes.length) return { ok: true, unchanged: true };
  const { data: saved, error } = await db.from('support_tickets')
    .update({ ...next, updated_at: new Date().toISOString() })
    .eq('id', id).eq('updated_at', before.updated_at).select('id');
  fail(error, 'save the ticket');
  if (!saved?.length) return { ok: false, status: 409, error: 'Someone else changed this ticket. Reload the page and try again.' };
  await addEvent(db, id, { event_type: 'changed', changes }, actor);
  return { ok: true };
}

export async function addTicketNote(id, input, actor = null, options = {}) {
  const db = database(options.db);
  const body = String(input?.body || '').trim().slice(0, 4000);
  if (!body) return { ok: false, error: 'Write a note first.' };
  if (!isUuid(id)) return { ok: false, status: 404, error: 'Ticket not found.' };
  const { data, error } = await db.from('support_tickets').select('id').eq('id', id).maybeSingle();
  fail(error, 'load the ticket');
  if (!data) return { ok: false, status: 404, error: 'Ticket not found.' };
  await addEvent(db, id, { event_type: input.event_type === 'call' ? 'call' : 'note', body }, actor);
  return { ok: true };
}
