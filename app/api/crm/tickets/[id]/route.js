import { ticketWrite } from '@/lib/crm/ticket-api';
import { updateTicket } from '@/lib/crm/tickets';

export async function PATCH(request, { params }) {
  const { id } = await params;
  return ticketWrite(request, (input, actor) => updateTicket(id, input, actor));
}
