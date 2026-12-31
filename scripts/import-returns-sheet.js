// One-time import of the returns sheet into tickets.
//   node --env-file=<env> scripts/import-returns-sheet.js <sheet.tsv>           (preview, changes nothing)
//   node --env-file=<env> scripts/import-returns-sheet.js <sheet.tsv> --apply
// Safe to run again: each sheet row is imported once. Keep the sheet out of Git.
import { readFile } from 'node:fs/promises';
import { createServiceClient } from '../lib/supabase/server.js';
import { linkSheetRow, parseReturnsSheet } from '../lib/crm/ticket-sheet.js';
import { findOrderByNumber } from '../lib/crm/tickets.js';

const file = process.argv.slice(2).find(argument => !argument.startsWith('--'));
const apply = process.argv.includes('--apply');
if (!file) throw new Error('Give the path of the sheet saved as tab-separated text.');
const db = createServiceClient();
if (!db) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');

const check = (result, action) => {
  if (result.error) throw new Error(`Could not ${action}: ${result.error.message}`);
  return result.data;
};

const rows = parseReturnsSheet(await readFile(file, 'utf8'));
const totals = { created: 0, already: 0, unlinked: 0 };
for (const row of rows) {
  const { order, ambiguous } = await findOrderByNumber(db, row.ticket.order_number);
  const shipments = order ? check(await db.from('shipments').select('waybill,status,shipment_type').eq('order_id', order.id), 'load shipments') : [];
  const ticket = linkSheetRow(row, order, shipments);
  const existing = check(await db.from('support_tickets').select('id').eq('import_key', ticket.import_key).maybeSingle(), 'check earlier imports');
  if (existing) totals.already += 1;
  if (!order) totals.unlinked += 1;
  const problems = [...row.warnings, ...(ambiguous ? ['more than one order has this number'] : !order ? ['no matching order'] : [])];
  console.log(`row ${row.row}: order ${ticket.order_number || '-'} | ${ticket.issue} | ${ticket.priority} | ${ticket.status}${existing ? ' | already imported' : ''}${problems.length ? ` | CHECK: ${problems.join('; ')}` : ''}`);
  if (!apply || existing) continue;
  const saved = check(await db.from('support_tickets').insert(ticket).select('id').single(), `import row ${row.row}`);
  const history = await db.from('support_ticket_events').insert({ ticket_id: saved.id, event_type: 'note', body: row.notes.join('\n'), actor_name: 'Sheet import' });
  if (history.error) {
    // Leave no half-imported ticket behind, so running again retries the row.
    check(await db.from('support_tickets').delete().eq('id', saved.id), `undo row ${row.row}`);
    check(history, `save the notes of row ${row.row}`);
  }
  totals.created += 1;
}
console.log(`${rows.length} rows. ${apply ? `${totals.created} tickets created` : 'Preview only, nothing saved'}. ${totals.already} already imported. ${totals.unlinked} without a matching order.`);
