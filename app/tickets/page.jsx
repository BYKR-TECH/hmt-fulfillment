import Link from 'next/link';
import { AppShell } from '@/components/app-shell';
import { LegPill, NextActionPill, PriorityPill, TicketStatusPill } from '@/components/ticket-pills';
import { hasPermission } from '@/lib/access-control';
import { currentUserProfile } from '@/lib/current-user';
import { ISSUE_TYPES, TICKET_PARTS, TICKET_PRIORITIES, TICKET_VIEWS, chatUrl, filterTickets, isClosed, labelFor } from '@/lib/crm/ticket-rules';
import { chatwootConfig } from '@/lib/crm/chatwoot';
import { listTickets } from '@/lib/crm/tickets';

export const dynamic = 'force-dynamic';

const NEXT_ACTIONS = [['check_customer', 'Check customer'], ['send_replacement', 'Send replacement'], ['arrange_return', 'Arrange return pickup'], ['chase_return', 'Chase return pickup'], ['chase_replacement', 'Hand replacement to courier'], ['diagnose', 'Diagnose and decide'], ['confirm_close', 'Confirm fix and close'], ['in_transit', 'Wait for delivery']];

export default async function TicketsPage({ searchParams }) {
  const params = await searchParams;
  const filters = Object.fromEntries(Object.entries(params || {}).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]));
  const profile = await currentUserProfile();
  let all = [];
  let error = '';
  try {
    all = await listTickets();
  } catch (cause) {
    error = cause.message;
  }
  const view = TICKET_VIEWS.some(([key]) => key === filters.view) ? filters.view : 'open';
  const tickets = filterTickets(all, { ...filters, view }, profile?.id);
  const chatwoot = chatwootConfig();
  return <AppShell>
    <header className="pageHeader">
      <div><h1>Tickets</h1><p className="muted">Technical issues, replacements and returns. Urgent and longest-waiting cases come first.</p></div>
      {hasPermission(profile, 'tickets.edit') ? <Link className="button" href="/tickets/new">New ticket</Link> : null}
    </header>
    <nav className="pageTabs" aria-label="Ticket views">
      {TICKET_VIEWS.map(([key, label]) => <Link key={key} className={key === view ? 'active' : undefined} aria-current={key === view ? 'page' : undefined} href={`/tickets?view=${key}`} prefetch={false}>{label} {error ? '' : filterTickets(all, { view: key }, profile?.id).length}</Link>)}
    </nav>
    {error ? <p className="odNotice danger" role="alert">{error}</p> : null}
    <section className="panel">
      <form className="filters" action="/tickets">
        <label><span>Search</span><input name="q" defaultValue={filters.q || ''} placeholder="Ticket, order, customer, phone, bike, issue or AWB" /></label>
        <Filter name="next" label="Next step" options={NEXT_ACTIONS} value={filters.next} />
        <Filter name="priority" label="Priority" options={TICKET_PRIORITIES} value={filters.priority} />
        <Filter name="type" label="Issue type" options={ISSUE_TYPES} value={filters.type} />
        <Filter name="part" label="Part" options={TICKET_PARTS} value={filters.part} />
        <input type="hidden" name="view" value={view} />
        <div className="toolbar"><button className="secondary">Filter</button><Link className="button secondary" href={`/tickets?view=${view}`}>Clear</Link></div>
      </form>
      <div className="tableWrap"><table>
        <thead><tr><th>Ticket</th><th>Customer</th><th>Bike and part</th><th>Issue</th><th>Next step</th><th>Replacement</th><th>Return</th><th>Status</th></tr></thead>
        <tbody>
          {tickets.map(ticket => <tr key={ticket.id}>
            <td><Link href={`/tickets/${ticket.id}`} prefetch={false}><strong>#{ticket.ticket_number}</strong></Link><span className="subtle">{reported(ticket)}</span></td>
            <td><strong>{ticket.customer_name || 'No name'}</strong><span className="subtle">{ticket.order_number ? (ticket.order_id ? <Link href={`/orders/${ticket.order_id}`} prefetch={false}>Order {ticket.order_number}</Link> : `Order ${ticket.order_number} (not found)`) : 'No order'}</span></td>
            <td>{ticket.bike_model || '-'}<span className="subtle">{labelFor(TICKET_PARTS, ticket.part)}</span></td>
            <td className="ticketIssue"><Link href={`/tickets/${ticket.id}`} prefetch={false}>{ticket.issue}</Link><span className="subtle">{labelFor(ISSUE_TYPES, ticket.issue_type)}</span>{chatUrl(ticket.chatwoot_conversation_id, chatwoot) ? <a className="subtle" href={chatUrl(ticket.chatwoot_conversation_id, chatwoot)} target="_blank" rel="noreferrer">Open chat</a> : null}</td>
            <td><NextActionPill ticket={ticket} /></td>
            <td><LegPill value={ticket.replacement_status} /></td>
            <td><LegPill value={ticket.return_status} /></td>
            <td><div className="statusStack"><TicketStatusPill value={ticket.status} />{isClosed(ticket) ? null : <PriorityPill value={ticket.priority} />}</div><span className="subtle">{ticket.assignee?.full_name || ticket.assignee?.email || 'Unassigned'}</span></td>
          </tr>)}
          {tickets.length || error ? null : <tr><td colSpan={8} className="empty">{all.length ? 'No tickets match.' : 'No tickets yet.'}</td></tr>}
        </tbody>
      </table></div>
    </section>
  </AppShell>;
}

function Filter({ name, label, options, value }) {
  return <label><span>{label}</span><select name={name} defaultValue={value || ''}><option value="">Any</option>{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>;
}

function reported(ticket) {
  if (!ticket.reported_at) return 'Date not recorded';
  const date = new Date(ticket.reported_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  if (isClosed(ticket)) return date;
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(ticket.reported_at)) / 86400000));
  return `${date} · ${days === 0 ? 'under a day' : days === 1 ? '1 day' : `${days} days`}`;
}
