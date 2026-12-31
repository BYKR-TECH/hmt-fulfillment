import { ticketWrite } from '@/lib/crm/ticket-api';
import { addTicketNote } from '@/lib/crm/tickets';

export async function POST(request, { params }) {
  const { id } = await params;
  return ticketWrite(request, (input, actor) => addTicketNote(id, input, actor));
}
