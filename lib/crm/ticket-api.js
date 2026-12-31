import { NextResponse } from 'next/server';
import { currentUserProfile } from '@/lib/current-user';

/** Shared request handling for ticket writes: who did it, bad JSON, and database errors. */
export async function ticketWrite(request, action) {
  let input;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid request.' }, { status: 400 });
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return NextResponse.json({ ok: false, error: 'Invalid request.' }, { status: 400 });
  try {
    const { status, ...result } = await action(input, await currentUserProfile());
    return NextResponse.json(result, { status: result.ok ? 200 : status || (result.duplicate ? 409 : 400) });
  } catch (error) {
    console.error('Ticket request failed:', error.message);
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
}
