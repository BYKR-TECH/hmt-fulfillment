import { LEG_STATUSES, TICKET_PRIORITIES, TICKET_STATUSES, labelFor, nextTicketAction } from '@/lib/crm/ticket-rules';

const LEG_TONES = { undecided: 'neutral', pending: 'danger', booked: 'warn', shipped: 'info', delivered: 'ok', not_necessary: 'neutral' };
const STATUS_TONES = { new: 'warn', in_progress: 'info', waiting_customer: 'neutral', waiting_part: 'neutral', resolved: 'ok', dismissed: 'neutral' };
const PRIORITY_TONES = { urgent: 'danger', high: 'warn', normal: 'neutral' };

function Pill({ tone, children }) {
  return <span className={`pill ticketPill ${tone}`}>{children}</span>;
}

export function LegPill({ value }) { return <Pill tone={LEG_TONES[value] || 'neutral'}>{labelFor(LEG_STATUSES, value)}</Pill>; }
export function TicketStatusPill({ value }) { return <Pill tone={STATUS_TONES[value] || 'neutral'}>{labelFor(TICKET_STATUSES, value)}</Pill>; }
export function PriorityPill({ value }) { return <Pill tone={PRIORITY_TONES[value] || 'neutral'}>{labelFor(TICKET_PRIORITIES, value)}</Pill>; }
export function NextActionPill({ ticket }) {
  const action = nextTicketAction(ticket);
  return <Pill tone={action.tone}>{action.label}</Pill>;
}
