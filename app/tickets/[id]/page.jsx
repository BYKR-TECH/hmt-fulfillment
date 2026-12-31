import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { CopyButton } from '@/components/copy-button';
import { StatusPill } from '@/components/status-pill';
import { TicketDetailsForm, TicketNoteForm, TicketProgressForm, TicketShippingForm } from '@/components/ticket-forms';
import { LegPill, NextActionPill, PriorityPill, TicketStatusPill } from '@/components/ticket-pills';
import { hasPermission } from '@/lib/access-control';
import { currentUserProfile } from '@/lib/current-user';
import { chatwootConfig } from '@/lib/crm/chatwoot';
import { ISSUE_TYPES, TICKET_PARTS, chatUrl, describeChange, isClosed, labelFor, shipmentLeg } from '@/lib/crm/ticket-rules';
import { getTicket, isPaidTicketOrder, listAssignees } from '@/lib/crm/tickets';

export const dynamic = 'force-dynamic';

const SOURCES = { manual: 'Added by the team', chatwoot: 'Chatwoot, automatically', import: 'Returns sheet' };
const EVENT_TITLES = { created: 'Ticket created', changed: 'Updated', note: 'Note', call: 'Call' };

export default async function TicketPage({ params }) {
  const { id } = await params;
  const [detail, team, profile] = await Promise.all([getTicket(id), listAssignees(), currentUserProfile()]);
  if (!detail) notFound();
  const { ticket, order, events, shipments } = detail;
  const people = Object.fromEntries(team.map(person => [person.id, person.full_name || person.email]));
  // Keep a deactivated assignee selectable, or saving would silently unassign them.
  const assignable = Object.entries({ ...(ticket.assigned_user_id ? { [ticket.assigned_user_id]: 'A former user' } : {}), ...people });
  const canEdit = hasPermission(profile, 'tickets.edit');
  const chatLink = chatUrl(ticket.chatwoot_conversation_id, chatwootConfig());
  // A saved form must restart from the saved values, not from what was typed.
  const version = ticket.updated_at;
  return <AppShell>
    <header className="pageHeader odHeader">
      <div>
        <Link className="odBack" href="/tickets" prefetch={false}>← All tickets</Link>
        <div className="odTitle"><h1>Ticket #{ticket.ticket_number}</h1><TicketStatusPill value={ticket.status} /><PriorityPill value={ticket.priority} /></div>
        <p className="muted">{[ticket.customer_name, ticket.bike_model, labelFor(TICKET_PARTS, ticket.part)].filter(Boolean).join(' · ')}</p>
      </div>
      <div className="toolbar">
        {chatLink ? <a className="button secondary" href={chatLink} target="_blank" rel="noreferrer">Open chat</a> : null}
        {order ? <Link className="button secondary" href={`/orders/${order.id}`} prefetch={false}>Open order</Link> : null}
      </div>
    </header>

    <div className="odColumns">
      <div>
        <section className="panel" aria-labelledby="issue-heading">
          <div className="panelHeader"><h2 id="issue-heading">Issue</h2><NextActionPill ticket={ticket} /></div>
          <div className="panelBody odStack">
            {ticket.needs_check && !isClosed(ticket) ? <p className="odNotice odFlush">This chat could not be matched to a paid order. Ask for the order number and add it under Edit, confirm the customer, or set the status to Not an issue.</p> : null}
            <p className="ticketIssueText">{ticket.issue}</p>
            <dl className="odFacts">
              <Fact label="Issue type">{labelFor(ISSUE_TYPES, ticket.issue_type)}</Fact>
              <Fact label="Reported">{ticket.reported_at ? formatDateTime(ticket.reported_at) : 'Date not recorded'}</Fact>
              <Fact label="Assigned to">{people[ticket.assigned_user_id] || (ticket.assigned_user_id ? 'A former user' : 'Nobody')}</Fact>
              <Fact label="Created from">{SOURCES[ticket.source]}</Fact>
              <Fact label="Verified">{ticket.verified ? 'Yes' : 'No'}</Fact>
              <Fact label="Chat" wide>{chatLink ? <span className="odCopyRow"><a href={chatLink} target="_blank" rel="noreferrer">{chatLink}</a><CopyButton value={chatLink} label="chat link" /></span> : ticket.chatwoot_conversation_id ? `Chat ${ticket.chatwoot_conversation_id}` : null}</Fact>
              {ticket.cause ? <Fact label="Cause" wide>{ticket.cause}</Fact> : null}
              {ticket.resolution ? <Fact label="Fix" wide>{ticket.resolution}</Fact> : null}
            </dl>
          </div>
        </section>

        <section className="panel" aria-labelledby="shipping-heading">
          <div className="panelHeader"><h2 id="shipping-heading">Replacement and return</h2>{order && canEdit ? <Link className="button secondary" href={`/orders/${order.id}#booking`} prefetch={false}>Book a shipment</Link> : null}</div>
          <div className="panelBody odStack">
            <dl className="odFacts">
              <Fact label="Replacement"><LegPill value={ticket.replacement_status} /></Fact>
              <Fact label="Replacement AWB"><Awb value={ticket.replacement_awb} /></Fact>
              <Fact label="Return"><LegPill value={ticket.return_status} /></Fact>
              <Fact label="Return AWB"><Awb value={ticket.return_awb} /></Fact>
            </dl>
            {shipments.length ? <div>
              <h3>Booked in Ops for this order</h3>
              <ul className="ticketShipments">{shipments.map(shipment => <li key={shipment.id}>
                <span>{shipmentLeg(shipment) === 'return' ? 'Return' : 'Replacement'}</span>
                <span>{shipment.waybill}</span><StatusPill value={shipment.status} />
                {shipment.tracking_url ? <a href={shipment.tracking_url} target="_blank" rel="noreferrer">Track</a> : null}
              </li>)}</ul>
            </div> : null}
            {canEdit ? <>
              <TicketShippingForm key={version} ticket={ticket} replacements={shipments.filter(item => shipmentLeg(item) === 'replacement')} returns={shipments.filter(item => shipmentLeg(item) === 'return')} />
              <p className="muted odFlush">Add the AWB of a shipment booked in Ops and its status follows the courier.</p>
            </> : null}
          </div>
        </section>

        <section className="panel" aria-labelledby="history-heading">
          <div className="panelHeader"><h2 id="history-heading">Notes and history</h2></div>
          <div className="panelBody odStack">
            {canEdit ? <TicketNoteForm ticketId={ticket.id} /> : null}
            <ol className="timeline odHistory">{events.map(event => <li className="timelineItem" key={event.id}>
              <strong>{EVENT_TITLES[event.event_type]}</strong>
              <small>{[formatDateTime(event.created_at), event.actor_name || 'System'].join(' · ')}</small>
              {event.body ? <p className="ticketIssueText">{event.body}</p> : null}
              {(event.changes || []).map(change => <p key={change.field}>{describeChange(change, people)}</p>)}
            </li>)}</ol>
          </div>
        </section>
      </div>

      <div>
        {canEdit ? <section className="panel" aria-labelledby="progress-heading">
          <div className="panelHeader"><h2 id="progress-heading">Progress</h2></div>
          <div className="panelBody"><TicketProgressForm key={version} ticket={ticket} people={assignable} /></div>
        </section> : null}
        <section className="panel" aria-labelledby="customer-heading">
          <div className="panelHeader"><h2 id="customer-heading">Customer and order</h2></div>
          <div className="panelBody"><dl className="odFacts">
            <Fact label="Name">{ticket.customer_name}</Fact>
            <Fact label="Phone">{ticket.phone ? <Phone value={ticket.phone} /> : null}</Fact>
            {ticket.alternate_phone ? <Fact label="Alternate phone"><Phone value={ticket.alternate_phone} /></Fact> : null}
            <Fact label="Email">{ticket.email}</Fact>
            <Fact label="Bike">{ticket.bike_model}</Fact>
            <Fact label="Order">{order ? <Link href={`/orders/${order.id}`} prefetch={false}>{order.order_number || order.external_order_id}</Link> : ticket.order_number ? `${ticket.order_number} (not found in Ops)` : null}</Fact>
            {order ? <Fact label="Order status"><StatusPill value={order.internal_status} /></Fact> : null}
            {order && !isPaidTicketOrder(order) ? <Fact label="Payment"><span className="dangerText">This order is not paid</span></Fact> : null}
          </dl></div>
        </section>
        {canEdit ? <section className="panel"><details className="ticketDetails">
          <summary>Edit issue, customer and order</summary>
          <div className="panelBody"><TicketDetailsForm key={version} ticket={ticket} chatLink={chatLink} /></div>
        </details></section> : null}
      </div>
    </div>
  </AppShell>;
}

function Fact({ label, wide = false, children }) {
  return <div className={wide ? 'wide' : undefined}><dt>{label}</dt><dd>{children || <span className="muted">Not set</span>}</dd></div>;
}

function Awb({ value }) {
  return value ? <span className="odCopyRow">{value}<CopyButton value={value} label={`AWB ${value}`} /></span> : <span className="muted">Not set</span>;
}

function Phone({ value }) {
  return <span className="odCopyRow"><a href={`tel:${String(value).replace(/[^\d+]/g, '')}`}>{value}</a><CopyButton value={value} label="phone number" /></span>;
}

function formatDateTime(value) {
  return new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
}
