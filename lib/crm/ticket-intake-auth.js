import { timingSafeEqual } from 'node:crypto';

/** The bot service proves itself with OPS_TICKET_INTAKE_SECRET. Unset means closed. */
export function isAuthorizedTicketIntake(request, env = process.env) {
  const secret = env.OPS_TICKET_INTAKE_SECRET || '';
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(request.headers?.get?.('authorization') || '');
  return given.length === expected.length && timingSafeEqual(given, expected);
}
