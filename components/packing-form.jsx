'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { PACKING_ITEMS } from '@/lib/crm/constants';

export function PackingForm({ order, checklist = [] }) {
  const router = useRouter();
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [packed, setPacked] = useState(() => new Set(checklist.filter(item => item.is_packed).map(item => item.item_name)));
  const alreadyPacked = order.internal_status === 'packed';

  function toggle(item, checked) {
    setPacked(current => {
      const next = new Set(current);
      if (checked) next.add(item); else next.delete(item);
      return next;
    });
  }

  async function submit(event) {
    event.preventDefault();
    const markPacked = event.nativeEvent.submitter?.value === 'mark_packed';
    const missing = PACKING_ITEMS.filter(item => !packed.has(item));
    if (markPacked && missing.length && !window.confirm(`Not ticked: ${missing.join(', ')}. Mark this order as packed anyway?`)) return;

    const body = Object.fromEntries(new FormData(event.currentTarget).entries());
    // Browsers omit unticked checkboxes. Send every item so one tick is not
    // mistaken for a complete checklist, and so unticking is saved.
    for (const item of PACKING_ITEMS) body[`item:${item}`] = packed.has(item) ? 'on' : 'off';
    if (markPacked || alreadyPacked) body.mark_packed = 'true';

    setBusy(true);
    setMessage('');
    setFailed(false);
    try {
      const response = await fetch(`/api/crm/orders/${order.id}/packing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Packing update failed.');
      setMessage(data.demo ? 'Checklist validated in demo mode.' : body.mark_packed || !missing.length ? 'Saved. Order is packed.' : 'Packing progress saved.');
      router.refresh();
    } catch (error) {
      setFailed(true);
      setMessage(error.message || 'Packing update failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid">
      <fieldset className="odFieldset">
        <legend>Items packed ({packed.size} of {PACKING_ITEMS.length})</legend>
        <div className="odChecklist">
          {PACKING_ITEMS.map(item => (
            <label className="checkItem" key={item}>
              <input type="checkbox" name={`item:${item}`} checked={packed.has(item)} onChange={event => toggle(item, event.target.checked)} />
              <span>{item}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <details className="odDisclosure">
        <summary>Package size and photo</summary>
        <div className="odDisclosureBody formGrid">
          <label>
            <span>Package weight (grams)</span>
            <input type="number" step="any" name="package_weight_grams" defaultValue={order.package_weight_grams || 500} />
          </label>
          <label>
            <span>Length (cm)</span>
            <input type="number" step="any" name="package_length_cm" defaultValue={order.package_length_cm || 24} />
          </label>
          <label>
            <span>Width (cm)</span>
            <input type="number" step="any" name="package_width_cm" defaultValue={order.package_width_cm || 18} />
          </label>
          <label>
            <span>Height (cm)</span>
            <input type="number" step="any" name="package_height_cm" defaultValue={order.package_height_cm || 8} />
          </label>
          <label className="full">
            <span>Packing photo URL</span>
            <input name="packing_photo_url" defaultValue={order.packing_photo_url || ''} placeholder="Upload to Supabase Storage and paste URL" />
          </label>
        </div>
      </details>
      <div className="toolbar">
        <button type="submit" value="save_progress" className={alreadyPacked ? '' : 'secondary'} disabled={busy}>{busy ? 'Saving…' : alreadyPacked ? 'Save packing details' : 'Save progress'}</button>
        {alreadyPacked ? null : <button type="submit" value="mark_packed" disabled={busy}>Mark as packed</button>}
        <span role="status" className={failed ? 'dangerText' : 'muted'}>{message}</span>
      </div>
    </form>
  );
}
