/** Explicit payment-pending evidence overrides workflow-generated paid timestamps. */
export function historicalPaymentEvidence(woo, ops) {
 const pendingNote = (woo.meta_data || []).find(m => m.key === '_payment_status_note' && /payment\s+pending/i.test(String(m.value || '')));
 const cancelled = ops?.status === 'cancelled' || woo.status === 'cancelled';
 const paidInWoo = Boolean(woo.date_paid || woo.date_paid_gmt);
 const conflict = cancelled && paidInWoo && ops?.payment_status !== 'paid';
 const status = conflict ? 'review' : pendingNote ? 'unpaid' : paidInWoo || ops?.payment_status === 'paid' ? 'paid' : 'unpaid';
 return { status, conflict, pendingNote: pendingNote ? String(pendingNote.value) : null };
}
