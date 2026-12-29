import { createServiceClient } from '@/lib/supabase/server';
import { getOrder } from './data';
import { wixOrderRecord } from './wix-archive.js';

/** One old Wix order with the payment, refund and tracking records archived from Wix. */
export async function getWixOrder(id) {
  const supabase = createServiceClient();
  if (!supabase) return null;
  const detail = await getOrder(id);
  if (!detail || detail.order.source !== 'wix') return null;
  const { data, error } = await supabase.from('orders').select('raw_order,payment_refs(raw_payment)').eq('id', detail.order.id).maybeSingle();
  if (error) throw new Error(`Could not load the Wix record: ${error.message}`);
  return { ...detail, record: wixOrderRecord(data || {}) };
}
