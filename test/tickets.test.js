import test from 'node:test';
import assert from 'node:assert/strict';
import { hasPermission, permissionForPath } from '../lib/access-control.js';
import {
  chatUrl, cleanTicketInput, closeBlocker, compareTickets, defaultPriority, describeChange, filterTickets, inferIssueType,
  legStatusFromShipment, nextTicketAction, ticketChanges, withLiveLegs
} from '../lib/crm/ticket-rules.js';
import { linkSheetRow, parseReturnsSheet } from '../lib/crm/ticket-sheet.js';

test('the issues the team records get the right type and priority', () => {
  const cases = {
    'Auto activation': ['auto_activation', 'urgent'],
    'decrease speed and auto enagging': ['auto_activation', 'urgent'],
    'Bike harness got burnt': ['electrical_damage', 'urgent'],
    'bike turns off itself instead of idling': ['bike_stops', 'urgent'],
    'Limp mode, mil error, removed kit': ['bike_stops', 'urgent'],
    'water damage': ['water_damage', 'urgent'],
    Bootloop: ['boot_loop', 'high'],
    'Overvoltage error': ['error_code', 'high'],
    'set button not working': ['button_fault', 'high'],
    'Overtake not working': ['button_fault', 'high'],
    'gear does not show when CAN connected': ['display', 'normal'],
    'Needs white to red obd converter': ['wrong_part', 'normal'],
    'Training video please': ['other', 'normal']
  };
  for (const [issue, [type, priority]] of Object.entries(cases)) {
    assert.equal(inferIssueType(issue), type, issue);
    assert.equal(defaultPriority(type), priority, issue);
  }
});

test('next step follows the replacement and return', () => {
  const next = (replacement_status, return_status, status = 'in_progress') => nextTicketAction({ status, replacement_status, return_status }).key;
  assert.equal(next('pending', 'delivered'), 'send_replacement');
  assert.equal(next('delivered', 'pending'), 'arrange_return');
  assert.equal(next('delivered', 'booked'), 'chase_return');
  assert.equal(next('booked', 'not_necessary'), 'chase_replacement');
  assert.equal(next('undecided', 'undecided'), 'diagnose');
  assert.equal(next('shipped', 'not_necessary'), 'in_transit');
  assert.equal(next('delivered', 'not_necessary'), 'confirm_close');
  assert.equal(next('pending', 'pending', 'resolved'), 'done');
});

test('a ticket cannot close with a part still owed or without cause and fix', () => {
  const done = { replacement_status: 'delivered', return_status: 'not_necessary', cause: 'Loose pin', resolution: 'New switch' };
  assert.equal(closeBlocker(done), '');
  assert.match(closeBlocker({ ...done, replacement_status: 'pending' }), /replacement/);
  assert.match(closeBlocker({ ...done, return_status: 'booked' }), /return/);
  assert.match(closeBlocker({ ...done, cause: ' ' }), /caused/);
});

test('a linked AWB takes the courier status; an unknown one keeps the typed status', () => {
  const ticket = { replacement_status: 'booked', replacement_awb: 'A1', return_status: 'pending', return_awb: 'B2' };
  const live = withLiveLegs(ticket, [{ waybill: 'A1', status: 'in-transit' }]);
  assert.equal(live.replacement_status, 'shipped');
  assert.equal(live.return_status, 'pending');
  assert.deepEqual(live.live_legs, { replacement: true });
  assert.equal(legStatusFromShipment('cancelled'), 'pending');
  assert.equal(legStatusFromShipment('something new'), null);
});

test('urgent and longest-waiting tickets come first and resolved ones last', () => {
  const tickets = [
    { ticket_number: 1, status: 'resolved', priority: 'urgent', reported_at: '2026-01-01' },
    { ticket_number: 2, status: 'new', priority: 'normal', reported_at: '2026-01-01' },
    { ticket_number: 3, status: 'new', priority: 'urgent', reported_at: '2026-03-01' },
    { ticket_number: 4, status: 'new', priority: 'urgent', reported_at: null }
  ];
  assert.deepEqual([...tickets].sort(compareTickets).map(ticket => ticket.ticket_number), [4, 3, 2, 1]);
});

test('ticket views and search', () => {
  const tickets = [
    { ticket_number: 1, status: 'new', assigned_user_id: 'me', order_number: '90001', issue: 'Boot loop' },
    { ticket_number: 2, status: 'waiting_part', assigned_user_id: null, order_number: '90002', issue: 'Loose switch' },
    { ticket_number: 3, status: 'resolved', assigned_user_id: 'me', order_number: '90003', issue: 'Boot loop' }
  ];
  const ids = filters => filterTickets(tickets, filters, 'me').map(ticket => ticket.ticket_number);
  assert.deepEqual(ids({}), [1, 2]);
  assert.deepEqual(ids({ view: 'mine' }), [1]);
  assert.deepEqual(ids({ view: 'unassigned' }), [2]);
  assert.deepEqual(ids({ view: 'waiting' }), [2]);
  assert.deepEqual(ids({ view: 'all', q: 'boot' }), [1, 3]);
  assert.deepEqual(ids({ q: '90002' }), [2]);
  assert.deepEqual(filterTickets(tickets, { view: 'mine' }, ''), []);
});

test('ticket input is limited to known fields and valid choices', () => {
  assert.deepEqual(cleanTicketInput({ issue: ' x ', source: 'import', import_key: 'y', created_by: 'z' }), { values: { issue: 'x' } });
  assert.match(cleanTicketInput({ status: 'gone' }).error, /status/);
  assert.match(cleanTicketInput({ issue: ' ' }).error, /issue/i);
  assert.match(cleanTicketInput({ assigned_user_id: 'x' }).error, /assign/);
  assert.deepEqual(cleanTicketInput({ verified: false }), { values: { verified: false } });
});

test('a pasted chat link is stored as its number and always links to our Chatwoot', () => {
  const stored = value => cleanTicketInput({ chatwoot_conversation_id: value }).values?.chatwoot_conversation_id;
  assert.equal(stored('https://chat.example.test/app/accounts/1/conversations/1234'), '1234');
  assert.equal(stored(' https://chat.example.test/app/accounts/1/inbox/3/conversations/1234?messageId=9 '), '1234');
  assert.equal(stored('#1234'), '1234');
  assert.equal(stored(''), null);
  for (const bad of ['javascript:1', 'https://chat.example.test/app/accounts/1/contacts/5', 'chat with Sai']) {
    assert.match(cleanTicketInput({ chatwoot_conversation_id: bad }).error, /Paste the link/);
  }
  const chatwoot = { baseUrl: 'https://chat.example.test', accountId: '1' };
  assert.equal(chatUrl('1234', chatwoot), 'https://chat.example.test/app/accounts/1/conversations/1234');
  assert.equal(chatUrl(null, chatwoot), '');
  assert.equal(chatUrl('1234', { baseUrl: '', accountId: '' }), '');
});

test('history lists only what changed, in plain words', () => {
  const changes = ticketChanges({ status: 'new', phone: null, issue: 'a' }, { status: 'waiting_part', phone: null, issue: 'a' });
  assert.deepEqual(changes.map(change => describeChange(change)), ['Status: New → Waiting on part']);
});

test('ticket pages and API need ticket permissions', () => {
  assert.equal(permissionForPath('/tickets'), 'tickets.view');
  assert.equal(permissionForPath('/tickets/new'), 'tickets.edit');
  assert.equal(permissionForPath('/api/crm/tickets/abc', 'PATCH'), 'tickets.edit');
  const can = role => hasPermission({ active: true, role }, 'tickets.edit');
  assert.deepEqual(['admin', 'operations_manager', 'support_operator', 'packing_operator', 'viewer'].map(can), [true, true, true, false, false]);
});

const SHEET = [
  ['Sr.No', 'Date', 'Name', 'Order Number', 'Model', 'Type', 'Issue', 'Replacement Status', 'Return Status', 'Case Status', 'notes', '', 'Verification'],
  ['1', '18/07/2026', '', '90001', 'Bike A', 'Moudle', 'Auto activation', 'Delivered', 'Shipment booked', 'Pending', 'City', '900000000001', 'verified', 'called, no answer'],
  ['2', 'this', '', '9xxxx', 'Bike B', 'Kit', 'Loose switch', 'Not Necessary', 'Not Necessary', 'Closed'],
  ['', '', '', '', 'Bike C', 'Gadget', 'Boot loop', 'Delivered', 'Lost', '']
].map(cells => cells.join('\t')).join('\n');

test('returns sheet rows become tickets without losing notes', () => {
  const [first, second, third] = parseReturnsSheet(SHEET);
  assert.equal(first.ticket.part, 'module');
  assert.equal(first.ticket.priority, 'urgent');
  assert.equal(first.ticket.return_status, 'booked');
  assert.equal(first.ticket.verified, true);
  assert.equal(first.ticket.reported_at, '2026-07-18T06:30:00.000Z');
  assert.deepEqual(first.notes.slice(1), ['City', '900000000001', 'called, no answer']);
  assert.equal(second.ticket.status, 'resolved');
  assert.equal(second.ticket.reported_at, null);
  assert.deepEqual(second.notes.slice(1), ['Date column said "this"']);
  assert.equal(third.ticket.status, 'in_progress');
  assert.deepEqual([...third.warnings].sort(), ['Return Status "Lost" not understood', 'Type "Gadget" not understood']);
  assert.equal(new Set([first, second, third].map(row => row.ticket.import_key)).size, 3);
});

test('an AWB quoted in the sheet is attached only to the leg it belongs to', () => {
  const [row] = parseReturnsSheet(SHEET);
  const order = { id: 'o', customers: { name: 'Test' } };
  const shipment = { waybill: '900000000001', status: 'pickup_pending', shipment_type: 'reverse' };
  assert.equal(linkSheetRow(row, order, [shipment]).return_awb, '900000000001');
  assert.equal(linkSheetRow(row, order, [{ ...shipment, status: 'delivered' }]).return_awb, undefined);
  assert.equal(linkSheetRow(row, order, [{ ...shipment, shipment_type: 'original' }]).return_awb, undefined);
});
