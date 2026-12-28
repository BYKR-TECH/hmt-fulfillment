'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { PACKING_ITEMS } from '@/lib/crm/constants';

export function PackingForm({ order, checklist = [] }) {
  const router = useRouter();
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(() => new Set(checklist.filter(item => item.is_packed).map(item => item.item_name)));
  const [packed, setPacked] = useState(saved);

  function toggle(item, checked) {
    setPacked(current => {
      const next = new Set(current);
      if (checked) next.add(item); else next.delete(item);
      return next;
    });
  }

  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget).entries());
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
      setSaved(current => new Set([...current, ...packed]));
      setMessage(data.demo ? 'Checklist validated in demo mode.' : packed.size ? 'Saved. Order marked as packed.' : 'Saved. Order is awaiting packing.');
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
      <p className="muted odFlush" id="packing-effect">
        {packed.size
          ? `Saving marks this order as packed${packed.size < PACKING_ITEMS.length ? `, even though ${PACKING_ITEMS.length - packed.size} of ${PACKING_ITEMS.length} items are not ticked` : ''}.`
          : 'Nothing is ticked, so saving sets this order to awaiting packing.'}
        {[...saved].some(item => !packed.has(item)) ? ' Items saved earlier stay recorded as packed even if you untick them here.' : ''}
      </p>
      <div className="toolbar">
        <button type="submit" disabled={busy} aria-describedby="packing-effect">{busy ? 'Saving…' : packed.size ? 'Save and mark as packed' : 'Save packing details'}</button>
        <span role="status" className={failed ? 'dangerText' : 'muted'}>{message}</span>
      </div>
    </form>
  );
}
