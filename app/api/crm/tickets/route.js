import { ticketWrite } from '@/lib/crm/ticket-api';
import { createTicket } from '@/lib/crm/tickets';

export async function POST(request) {
  return ticketWrite(request, (input, actor) => createTicket(input, actor));
}
