import { isDealerSameOrigin } from '@/lib/dropship/origin';
import { requirePermission } from '@/lib/current-user';
import { createServiceClient } from '@/lib/supabase/server';
export async function POST(request) {
 try {
  if (!isDealerSameOrigin(request)) return new Response('Invalid origin', { status: 403 });
  const actor = await requirePermission('admin'), form = await request.formData();
  const action = form.get('action');
  if (!['accept', 'reject'].includes(action)) return new Response('Invalid action', { status: 400 });
  const { error } = await createServiceClient().rpc('dropship_review_payment', { p_payment_id: form.get('payment_id'), p_accept: action === 'accept', p_actor: actor.auth_user.id });
  if (error) return new Response('Payment could not be reviewed. Check the outstanding amount and whether it was already reviewed.', { status: 409 });
  return Response.redirect(new URL('/dropshipping', request.url),303);
 } catch { return new Response('Administrator required', { status:403 }); }
}
