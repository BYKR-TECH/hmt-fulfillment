import { isDealerSameOrigin } from '@/lib/dropship/origin';
import { dealerContext } from '@/lib/dropship/auth';
import { randomUUID } from 'node:crypto';
export async function POST(request, { params }) {
 try {
  if (!isDealerSameOrigin(request)) return Response.json({ error: 'Invalid origin' }, { status: 403 });
  const { db, dealer } = await dealerContext(); const { id } = await params;
  const { data: order, error } = await db.from('dropship_orders').select('id,payment_status').eq('id', id).eq('dealer_id', dealer.id).maybeSingle();
  if (error || !order) return Response.json({ error: 'Order not found' }, { status: 404 });
  if (order.payment_status === 'paid') throw new Error('Order is already paid');
  if (Number(request.headers.get('content-length')) > 6000000) throw new Error('Receipt must be under 5 MB');
  const form = await request.formData(), proof = form.get('proof');
  const reference = String(form.get('reference') || '').trim(), amount = String(form.get('amount') || '');
  if (!reference || reference.length > 200 || !/^\d{1,9}(\.\d{1,2})?$/.test(amount)) throw new Error('Invalid payment details');
  const amountPaise = Math.round(Number(amount) * 100);
  if (amountPaise <= 0 || !proof || proof.size <= 0 || proof.size > 5000000 || !['application/pdf','image/jpeg','image/png'].includes(proof.type)) throw new Error('Upload a PDF, JPEG or PNG under 5 MB');
  const proofPath = `${dealer.id}/${order.id}/${randomUUID()}`;
  const bytes = Buffer.from(await proof.arrayBuffer());
  const valid = proof.type === 'application/pdf' ? bytes.subarray(0,5).toString() === '%PDF-' : proof.type === 'image/png' ? bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!valid) throw new Error('Receipt content does not match its file type');
  const { error: uploadError } = await db.storage.from('dropship-payment-proofs').upload(proofPath, bytes, { contentType: proof.type, upsert: false });
  if (uploadError) throw new Error('Receipt upload failed');
  const { error: saveError } = await db.from('dropship_payment_submissions').insert({ order_id: order.id, reference, amount_paise: amountPaise, proof_path: proofPath });
  if (saveError) { await db.storage.from('dropship-payment-proofs').remove([proofPath]); throw new Error('Payment submission failed'); }
  // Payment confirmation is reserved for operators; a submission never marks an order paid.
  return Response.json({ ok: true }, { status: 201 });
 } catch(e) { return Response.json({ error: e.message }, { status: e.message === 'UNAUTHORIZED' ? 401 : e.message === 'FORBIDDEN' ? 403 : 400 }); }
}
