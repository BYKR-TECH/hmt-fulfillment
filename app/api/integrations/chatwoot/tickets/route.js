import { NextResponse } from 'next/server';
import { isAuthorizedTicketIntake } from '@/lib/crm/ticket-intake-auth';
import { intakeTicket } from '@/lib/crm/ticket-intake';

export async function POST(request) {
  if (!isAuthorizedTicketIntake(request)) return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 });
  try {
    const { status, ...result } = await intakeTicket(await request.json());
    return NextResponse.json(result, { status: result.ok ? 200 : status || 400 });
  } catch (error) {
    console.error('Ticket intake failed:', error.message);
    return NextResponse.json({ ok: false, error: 'Ticket intake failed.' }, { status: 500 });
  }
}
