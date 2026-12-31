import Link from 'next/link';
import { AppShell } from '@/components/app-shell';
import { NewTicketForm } from '@/components/ticket-forms';
import { getOrderForTicket, listAssignees } from '@/lib/crm/tickets';

export const dynamic = 'force-dynamic';

export default async function NewTicketPage({ searchParams }) {
  const { order: orderId } = await searchParams;
  const [order, team] = await Promise.all([typeof orderId === 'string' ? getOrderForTicket(orderId) : null, listAssignees()]);
  return <AppShell>
    <header className="pageHeader"><div><Link className="odBack" href="/tickets" prefetch={false}>← All tickets</Link><h1>New ticket</h1><p className="muted">For problems reported by phone, at the workshop or in a chat.</p></div></header>
    <section className="panel"><div className="panelBody"><NewTicketForm order={order} people={team.map(person => [person.id, person.full_name || person.email])} /></div></section>
  </AppShell>;
}
