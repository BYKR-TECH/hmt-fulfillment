'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ISSUE_TYPES, LEG_STATUSES, TICKET_PARTS, TICKET_PRIORITIES, TICKET_STATUSES } from '@/lib/crm/ticket-rules';

function useTicketRequest() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  async function send(url, method, body) {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({ ok: false, error: 'Ops did not respond properly. Try again.' }));
      setResult(data);
      return data;
    } catch {
      const data = { ok: false, error: 'Could not reach Ops. Check your connection and try again.' };
      setResult(data);
      return data;
    } finally {
      setBusy(false);
    }
  }
  return { busy, result, send };
}

function Message({ result, success = 'Saved.' }) {
  if (!result) return null;
  return result.ok
    ? <span className="muted" role="status">{result.unchanged ? 'Nothing changed.' : success}</span>
    : <span className="dangerText" role="alert">{result.error}</span>;
}

function Text({ name, label, value = '', full = false, ...props }) {
  return <label className={full ? 'full' : undefined}><span>{label}</span><input name={name} defaultValue={value || ''} {...props} /></label>;
}

function Choice({ name, label, options, value, blank, ...props }) {
  return <label><span>{label}</span><select name={name} defaultValue={value || ''} {...props}>
    {blank ? <option value="">{blank}</option> : null}
    {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
  </select></label>;
}

export function NewTicketForm({ order, people }) {
  const router = useRouter();
  const { busy, result, send } = useTicketRequest();

  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    const data = await send('/api/crm/tickets', 'POST', body);
    if (data.ok) router.push(`/tickets/${data.ticket.id}`);
  }

  return <form className="formGrid" onSubmit={submit}>
    {order
      ? <><input type="hidden" name="order_id" value={order.id} /><Text name="order_number" label="Order number" value={order.order_number || order.external_order_id} readOnly /></>
      : <Text name="order_number" label="Order number" placeholder="Fills in the customer and bike" autoComplete="off" />}
    <Choice name="part" label="Part" options={TICKET_PARTS} value="kit" />
    <label className="full"><span>Issue</span><textarea name="issue" required maxLength={2000} placeholder="What the customer says is wrong" /></label>
    <Choice name="issue_type" label="Issue type" options={ISSUE_TYPES} blank="Work out from the issue" />
    <Choice name="priority" label="Priority" options={TICKET_PRIORITIES} blank="Work out from the issue type" />
    <Choice name="assigned_user_id" label="Assign to" options={people} blank="Nobody yet" />
    <Text name="customer_name" label="Customer name" value={order?.customers?.name} />
    <Text name="phone" label="Phone" value={order?.customers?.phone} type="tel" />
    <Text name="alternate_phone" label="Alternate phone" type="tel" />
    <Text name="email" label="Email" value={order?.customers?.email} type="email" />
    <Text name="bike_model" label="Bike model" value={order?.bike_model} />
    <Text name="chatwoot_conversation_id" label="Chat link" value={order?.chatwoot_conversation_id} placeholder="Paste the Chatwoot link or chat number" />
    {result?.duplicate ? <label className="full checkItem"><input type="checkbox" name="allow_duplicate" /><span>This is a separate problem, create another ticket</span></label> : null}
    <div className="toolbar full">
      <button disabled={busy}>{busy ? 'Creating…' : 'Create ticket'}</button>
      <Message result={result} success="Created." />
      {result?.duplicate ? <Link className="button secondary" href={`/tickets/${result.duplicate.id}`}>Open ticket #{result.duplicate.ticket_number}</Link> : null}
    </div>
  </form>;
}

function useTicketSave(ticket) {
  const router = useRouter();
  const request = useTicketRequest();
  async function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    if (form.elements.customer_confirmed?.checked) body.needs_check = false;
    if (form.elements.verified) body.verified = form.elements.verified.checked;
    const data = await request.send(`/api/crm/tickets/${ticket.id}`, 'PATCH', { ...body, expected_updated_at: ticket.updated_at });
    if (data.ok) router.refresh();
  }
  return { ...request, save };
}

export function TicketProgressForm({ ticket, people }) {
  const { busy, result, save } = useTicketSave(ticket);
  const [status, setStatus] = useState(ticket.status);
  return <form className="formGrid" onSubmit={save}>
    <Choice name="status" label="Status" options={TICKET_STATUSES} value={ticket.status} onChange={event => setStatus(event.target.value)} />
    <Choice name="priority" label="Priority" options={TICKET_PRIORITIES} value={ticket.priority} />
    <Choice name="assigned_user_id" label="Assigned to" options={people} value={ticket.assigned_user_id} blank="Nobody" />
    <label className="checkItem"><input type="checkbox" name="verified" defaultChecked={ticket.verified} /><span>Verified</span></label>
    {ticket.needs_check ? <label className="full checkItem"><input type="checkbox" name="customer_confirmed" /><span>Customer checked: this is a real case</span></label> : null}
    {status === 'resolved' ? <>
      <label className="full"><span>What caused it</span><textarea name="cause" required defaultValue={ticket.cause || ''} /></label>
      <label className="full"><span>What fixed it</span><textarea name="resolution" required defaultValue={ticket.resolution || ''} /></label>
    </> : null}
    <div className="toolbar full"><button disabled={busy}>{busy ? 'Saving…' : 'Save'}</button><Message result={result} /></div>
  </form>;
}

function LegFields({ ticket, leg, title, shipments }) {
  const live = Boolean(ticket.live_legs?.[leg]);
  const listId = `${leg}-awbs`;
  return <>
    <Choice name={`${leg}_status`} label={live ? `${title} (from courier)` : title} options={LEG_STATUSES} value={ticket[`${leg}_status`]} disabled={live} />
    <Text name={`${leg}_awb`} label={`${title} AWB`} value={ticket[`${leg}_awb`]} list={listId} autoComplete="off" />
    <datalist id={listId}>{shipments.map(shipment => <option key={shipment.id} value={shipment.waybill}>{String(shipment.status || '').replaceAll('_', ' ')}</option>)}</datalist>
  </>;
}

export function TicketShippingForm({ ticket, replacements, returns }) {
  const { busy, result, save } = useTicketSave(ticket);
  return <form className="formGrid" onSubmit={save}>
    <LegFields ticket={ticket} leg="replacement" title="Replacement" shipments={replacements} />
    <LegFields ticket={ticket} leg="return" title="Return" shipments={returns} />
    <div className="toolbar full"><button disabled={busy}>{busy ? 'Saving…' : 'Save shipping'}</button><Message result={result} /></div>
  </form>;
}

export function TicketDetailsForm({ ticket, chatLink }) {
  const { busy, result, save } = useTicketSave(ticket);
  return <form className="formGrid" onSubmit={save}>
    <label className="full"><span>Issue</span><textarea name="issue" required maxLength={2000} defaultValue={ticket.issue} /></label>
    <Choice name="issue_type" label="Issue type" options={ISSUE_TYPES} value={ticket.issue_type} />
    <Choice name="part" label="Part" options={TICKET_PARTS} value={ticket.part} />
    <Text name="bike_model" label="Bike model" value={ticket.bike_model} />
    <Text name="order_number" label="Order number" value={ticket.order_number} />
    <Text name="customer_name" label="Customer name" value={ticket.customer_name} />
    <Text name="phone" label="Phone" value={ticket.phone} type="tel" />
    <Text name="alternate_phone" label="Alternate phone" value={ticket.alternate_phone} type="tel" />
    <Text name="email" label="Email" value={ticket.email} type="email" />
    <Text name="chatwoot_conversation_id" label="Chat link" value={chatLink || ticket.chatwoot_conversation_id} placeholder="Paste the Chatwoot link or chat number" />
    <div className="toolbar full"><button disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button><Message result={result} /></div>
  </form>;
}

export function TicketNoteForm({ ticketId }) {
  const router = useRouter();
  const { busy, result, send } = useTicketRequest();
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = await send(`/api/crm/tickets/${ticketId}/notes`, 'POST', Object.fromEntries(new FormData(form)));
    if (!data.ok) return;
    form.reset();
    router.refresh();
  }
  return <form className="formGrid" onSubmit={submit}>
    <label className="full"><span>Add a note or call result</span><textarea name="body" required maxLength={4000} placeholder="e.g. Called, customer did not know which part to return" /></label>
    <Choice name="event_type" label="Type" options={[['note', 'Note'], ['call', 'Call']]} value="note" />
    <div className="toolbar full"><button className="secondary" disabled={busy}>{busy ? 'Adding…' : 'Add'}</button><Message result={result} success="Added." /></div>
  </form>;
}
