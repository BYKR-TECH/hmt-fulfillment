import { defaultPriority, inferIssueType, legStatusFromShipment, shipmentLeg } from './ticket-rules.js';

const PARTS = { kit: 'kit', harness: 'harness', switch: 'switch', module: 'module', moudle: 'module' };
const LEGS = { pending: 'pending', 'shipment booked': 'booked', shipped: 'shipped', delivered: 'delivered', 'not necessary': 'not_necessary' };

function cell(value) {
  return String(value || '').trim();
}

function sheetDate(value) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(cell(value));
  return match ? new Date(`${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}T12:00:00+05:30`).toISOString() : null;
}

/**
 * Rows of the "HMT-CC Returns" sheet, copied as tab-separated text, as tickets.
 * Anything not understood is reported instead of being guessed or dropped.
 */
export function parseReturnsSheet(text) {
  const lines = String(text || '').split(/\r?\n/).filter(line => line.trim());
  const header = lines[0]?.split('\t').map(cell) || [];
  for (const name of ['Order Number', 'Issue', 'Replacement Status', 'Return Status', 'Case Status']) {
    if (!header.includes(name)) throw new Error(`The sheet has no "${name}" column.`);
  }
  const noteColumn = header.indexOf('notes');
  const verifiedColumn = header.indexOf('Verification');
  return lines.slice(1).map((line, index) => {
    const cells = line.split('\t');
    const get = name => cell(cells[header.indexOf(name)]);
    const warnings = [];
    const leg = name => {
      const value = LEGS[get(name).toLowerCase()];
      if (!value) warnings.push(`${name} "${get(name)}" not understood`);
      return value || 'undecided';
    };
    const part = PARTS[get('Type').toLowerCase()];
    if (!part) warnings.push(`Type "${get('Type')}" not understood`);
    const issue = get('Issue');
    const issueType = inferIssueType(issue);
    const closed = get('Case Status').toLowerCase() === 'closed';
    const date = get('Date');
    const reportedAt = sheetDate(date);
    // Everything to the right of Case Status except the Verification mark is free text.
    const notes = cells.slice(noteColumn).map(cell).filter((value, offset) => value && noteColumn + offset !== verifiedColumn);
    if (date && !reportedAt) notes.push(`Date column said "${date}"`);
    const serial = get('Sr.No');
    return {
      row: index + 2,
      warnings,
      notes: [`Imported from the returns sheet, row ${index + 2}${serial ? `, Sr.No ${serial}` : ''}.`, ...notes],
      ticket: {
        import_key: `returns-sheet:${index + 2}`,
        source: 'import',
        order_number: get('Order Number') || null,
        customer_name: get('Name') || null,
        bike_model: get('Model') || null,
        part: part || 'other',
        issue: issue || 'Not recorded in the sheet',
        issue_type: issueType,
        priority: defaultPriority(issueType),
        status: closed ? 'resolved' : 'in_progress',
        replacement_status: leg('Replacement Status'),
        return_status: leg('Return Status'),
        verified: cell(cells[verifiedColumn]).toLowerCase() === 'verified',
        reported_at: reportedAt
      }
    };
  });
}

/** Fill in what Ops already knows about the order, including AWBs quoted in the notes. */
export function linkSheetRow(row, order, shipments = []) {
  if (!order) return row.ticket;
  const ticket = {
    ...row.ticket,
    order_id: order.id,
    customer_name: row.ticket.customer_name || order.customers?.name || null,
    phone: order.customers?.phone || null,
    email: order.customers?.email || null,
    chatwoot_conversation_id: order.chatwoot_conversation_id || null
  };
  for (const shipment of shipments) {
    const leg = shipmentLeg(shipment);
    const waybill = cell(shipment.waybill);
    if (!leg || !waybill || !row.notes.some(note => note.split(/\D+/).includes(waybill))) continue;
    // Only attach it when the courier agrees; the sheet was kept by hand.
    if (legStatusFromShipment(shipment.status) === ticket[`${leg}_status`]) ticket[`${leg}_awb`] = waybill;
  }
  return ticket;
}
