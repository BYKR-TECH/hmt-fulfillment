// Ticket vocabulary and rules. No data access, so forms, pages, the sheet
// import and tests all share the same definitions.

export const TICKET_PARTS = [['kit', 'Kit'], ['module', 'Module'], ['switch', 'Switch'], ['harness', 'Harness'], ['other', 'Other']];

export const TICKET_STATUSES = [
  ['new', 'New'],
  ['in_progress', 'In progress'],
  ['waiting_customer', 'Waiting on customer'],
  ['waiting_part', 'Waiting on part'],
  ['resolved', 'Resolved'],
  ['dismissed', 'Not an issue']
];

export function isClosed(ticket) {
  return ticket.status === 'resolved' || ticket.status === 'dismissed';
}

export const TICKET_PRIORITIES = [['urgent', 'Urgent'], ['high', 'High'], ['normal', 'Normal']];

/** Replacement and return each move through the same steps. */
export const LEG_STATUSES = [
  ['undecided', 'Not decided'],
  ['pending', 'Pending'],
  ['booked', 'Shipment booked'],
  ['shipped', 'Shipped'],
  ['delivered', 'Delivered'],
  ['not_necessary', 'Not necessary']
];

/** [value, label, default priority, words that suggest it]. First match wins. */
const ISSUE_TYPE_RULES = [
  ['auto_activation', 'Auto activation', 'urgent', /auto(?:matic(?:ally)?)?[\s-]*(?:activat|engag|enag)|activates? (?:by )?itself|unintended/i],
  ['electrical_damage', 'Burnt or electrical damage', 'urgent', /burn|smoke|melt|short circuit/i],
  ['bike_stops', 'Bike stalls or will not start', 'urgent', /turns? off|stall|(?:not|n't) start|shuts? (?:off|down)|limp mode/i],
  ['throttle', 'Throttle not responding', 'urgent', /throttle.*(?:not|n't|stuck)|stuck throttle/i],
  ['water_damage', 'Water damage', 'urgent', /water|\brain/i],
  ['boot_loop', 'Boot loop', 'high', /boot\s*loop/i],
  ['error_code', 'Error on the bike', 'high', /error|overvoltage|\bmil\b|check engine/i],
  ['button_fault', 'Switch or button fault', 'high', /button|switch|overtake/i],
  ['display', 'Display or CAN problem', 'normal', /\bcan\b.*connect|gear.*show|display/i],
  ['wrong_part', 'Wrong or missing part', 'normal', /converter|missing|wrong/i],
  ['install_help', 'Installation help', 'normal', /install/i],
  ['other', 'Other', 'normal', null]
];

export const ISSUE_TYPES = ISSUE_TYPE_RULES.map(([value, label]) => [value, label]);

const OPEN_LEG = new Set(['pending', 'booked']);
const SETTLED_LEG = new Set(['delivered', 'not_necessary']);
const PRIORITY_RANK = { urgent: 0, high: 1, normal: 2 };

export function labelFor(options, value) {
  return options.find(([key]) => key === value)?.[1] || String(value || '').replaceAll('_', ' ');
}

export function inferIssueType(text) {
  return ISSUE_TYPE_RULES.find(([, , , pattern]) => pattern?.test(String(text || '')))?.[0] || 'other';
}

export function defaultPriority(issueType) {
  return ISSUE_TYPE_RULES.find(([value]) => value === issueType)?.[2] || 'normal';
}

/** Courier status of a shipment as a replacement/return step, or null if unrecognised. */
export function legStatusFromShipment(status) {
  const key = String(status || '').trim().toLowerCase().replaceAll('-', '_').replaceAll(' ', '_');
  if (key === 'delivered') return 'delivered';
  if (['picked_up', 'in_transit', 'out_for_delivery', 'shipped'].includes(key)) return 'shipped';
  if (['booked', 'shipment_booked', 'pickup_pending', 'pending_international'].includes(key)) return 'booked';
  if (key.startsWith('rto') || ['cancelled', 'canceled', 'failed', 'failed_delivery', 'returned', 'lost_damaged'].includes(key)) return 'pending';
  return null;
}

export function shipmentLeg(shipment = {}) {
  if (shipment.shipment_type === 'replacement') return 'replacement';
  if (shipment.shipment_type === 'reverse') return 'return';
  return null;
}

/**
 * When a leg's AWB belongs to a shipment in Ops, the courier's status wins over
 * the typed one, so nobody has to keep the ticket in step by hand.
 */
export function withLiveLegs(ticket, shipments = []) {
  const live = { ...ticket, live_legs: {} };
  for (const leg of ['replacement', 'return']) {
    const awb = String(ticket[`${leg}_awb`] || '').trim();
    const shipment = awb ? shipments.find(item => String(item.waybill || '').trim() === awb) : null;
    const status = shipment ? legStatusFromShipment(shipment.status) : null;
    if (!status) continue;
    live[`${leg}_status`] = status;
    live.live_legs[leg] = true;
  }
  return live;
}

/** What has to happen next, in the order the team works a case. */
export function nextTicketAction(ticket) {
  if (isClosed(ticket)) return { key: 'done', label: 'Closed', tone: 'ok' };
  if (ticket.needs_check) return { key: 'check_customer', label: 'Check customer', tone: 'warn' };
  const replacement = ticket.replacement_status;
  const back = ticket.return_status;
  if (replacement === 'pending') return { key: 'send_replacement', label: 'Send replacement', tone: 'danger' };
  if (back === 'pending') return { key: 'arrange_return', label: 'Arrange return pickup', tone: 'danger' };
  if (back === 'booked') return { key: 'chase_return', label: 'Chase return pickup', tone: 'warn' };
  if (replacement === 'booked') return { key: 'chase_replacement', label: 'Hand replacement to courier', tone: 'warn' };
  if (replacement === 'undecided' || back === 'undecided') return { key: 'diagnose', label: 'Diagnose and decide', tone: 'warn' };
  if (SETTLED_LEG.has(replacement) && SETTLED_LEG.has(back)) return { key: 'confirm_close', label: 'Confirm fix and close', tone: 'info' };
  return { key: 'in_transit', label: 'Wait for delivery', tone: 'neutral' };
}

export function closeBlocker(ticket) {
  if (OPEN_LEG.has(ticket.replacement_status)) return 'The replacement has not been sent yet. Update it, or mark it not necessary, before closing.';
  if (OPEN_LEG.has(ticket.return_status)) return 'The return has not been collected yet. Update it, or mark it not necessary, before closing.';
  if (!String(ticket.cause || '').trim() || !String(ticket.resolution || '').trim()) return 'Write what caused the problem and what fixed it before closing.';
  return '';
}

/** True when `candidate` is more serious than `current`. */
export function outranks(candidate, current) {
  return (PRIORITY_RANK[candidate] ?? 9) < (PRIORITY_RANK[current] ?? 9);
}

/** Open before closed, then priority, then longest waiting. Undated cases are the oldest. */
export function compareTickets(a, b) {
  const resolved = Number(isClosed(a)) - Number(isClosed(b));
  if (resolved) return resolved;
  const priority = (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
  if (priority) return priority;
  const age = (Date.parse(a.reported_at) || 0) - (Date.parse(b.reported_at) || 0);
  return age || Number(a.ticket_number) - Number(b.ticket_number);
}

export const TICKET_VIEWS = [['open', 'Open'], ['check', 'Needs checking'], ['mine', 'Mine'], ['unassigned', 'Unassigned'], ['waiting', 'Waiting'], ['resolved', 'Closed'], ['all', 'All']];

export function filterTickets(tickets, filters = {}, userId = '') {
  const view = filters.view || 'open';
  const needle = String(filters.q || '').trim().toLowerCase().replace(/^#/, '');
  return tickets.filter(ticket => {
    const open = !isClosed(ticket);
    if (view === 'check' && !(open && ticket.needs_check)) return false;
    if (view === 'open' && !open) return false;
    if (view === 'mine' && !(open && userId && ticket.assigned_user_id === userId)) return false;
    if (view === 'unassigned' && !(open && !ticket.assigned_user_id)) return false;
    if (view === 'waiting' && !['waiting_customer', 'waiting_part'].includes(ticket.status)) return false;
    if (view === 'resolved' && open) return false;
    if (filters.priority && ticket.priority !== filters.priority) return false;
    if (filters.part && ticket.part !== filters.part) return false;
    if (filters.type && ticket.issue_type !== filters.type) return false;
    if (filters.next && nextTicketAction(ticket).key !== filters.next) return false;
    if (!needle) return true;
    return [ticket.ticket_number, ticket.order_number, ticket.customer_name, ticket.phone, ticket.alternate_phone, ticket.email,
      ticket.bike_model, ticket.issue, ticket.replacement_awb, ticket.return_awb]
      .some(value => String(value || '').toLowerCase().includes(needle));
  });
}

const CHOICES = {
  part: TICKET_PARTS, issue_type: ISSUE_TYPES, priority: TICKET_PRIORITIES, status: TICKET_STATUSES,
  replacement_status: LEG_STATUSES, return_status: LEG_STATUSES
};
const TEXT_LIMITS = {
  order_number: 60, customer_name: 200, phone: 40, alternate_phone: 40, email: 200, bike_model: 200, issue: 2000,
  replacement_awb: 60, return_awb: 60, cause: 2000, resolution: 2000
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value) {
  return UUID.test(String(value || ''));
}

/** Chat number from a pasted Chatwoot link or a plain number; null if it is neither. */
export function chatNumber(value) {
  const text = String(value ?? '').trim();
  return /^#?(\d{1,18})$/.exec(text)?.[1] || /^https?:\/\/\S+\/conversations\/(\d{1,18})(?:[/?#]\S*)?$/i.exec(text)?.[1] || null;
}

/** Link to a chat in our own Chatwoot. Built from the number, so a ticket never links anywhere else. */
export function chatUrl(conversationId, { baseUrl, accountId } = {}) {
  const number = chatNumber(conversationId);
  return number && baseUrl && accountId ? `${baseUrl}/app/accounts/${accountId}/conversations/${number}` : '';
}

/** Keep known fields only, and reject values the database would refuse. */
export function cleanTicketInput(input = {}) {
  const values = {};
  for (const [field, limit] of Object.entries(TEXT_LIMITS)) {
    if (input[field] === undefined) continue;
    values[field] = String(input[field] ?? '').trim().slice(0, limit) || null;
  }
  for (const [field, options] of Object.entries(CHOICES)) {
    if (input[field] === undefined || input[field] === '') continue;
    if (!options.some(([key]) => key === input[field])) return { error: `Choose a valid ${field.replaceAll('_', ' ')}.` };
    values[field] = input[field];
  }
  if (input.assigned_user_id !== undefined) {
    if (input.assigned_user_id && !isUuid(input.assigned_user_id)) return { error: 'Choose a valid person to assign.' };
    values.assigned_user_id = input.assigned_user_id || null;
  }
  if (input.needs_check !== undefined) values.needs_check = [true, 'true', 'on'].includes(input.needs_check);
  if (input.verified !== undefined) values.verified = [true, 'true', 'on'].includes(input.verified);
  if (input.chatwoot_conversation_id !== undefined) {
    const typed = String(input.chatwoot_conversation_id ?? '').trim();
    values.chatwoot_conversation_id = chatNumber(typed);
    if (typed && !values.chatwoot_conversation_id) return { error: 'Paste the link of the Chatwoot chat, or its number.' };
  }
  if ('issue' in values && !values.issue) return { error: 'Describe the issue.' };
  return { values };
}

export function ticketChanges(before, after) {
  return Object.keys(after)
    .filter(field => !['updated_at', 'resolved_at'].includes(field) && (before[field] ?? null) !== (after[field] ?? null))
    .map(field => ({ field, from: before[field] ?? null, to: after[field] ?? null }));
}

export function describeChange({ field, from, to }, people = {}) {
  const names = { assigned_user_id: 'Assigned to', issue_type: 'Issue type', replacement_awb: 'Replacement AWB', return_awb: 'Return AWB', chatwoot_conversation_id: 'Chatwoot chat', order_id: 'Linked order' };
  const name = names[field] || `${field.charAt(0).toUpperCase()}${field.slice(1).replaceAll('_', ' ')}`;
  if (field === 'order_id') return to ? 'Order linked' : 'Order unlinked';
  const show = value => {
    if (value === null || value === undefined || value === '') return field === 'assigned_user_id' ? 'nobody' : 'empty';
    if (field === 'assigned_user_id') return people[value] || 'a former user';
    if (typeof value === 'boolean') return value ? 'yes' : 'no';
    return CHOICES[field] ? labelFor(CHOICES[field], value) : String(value);
  };
  return `${name}: ${show(from)} → ${show(to)}`;
}
