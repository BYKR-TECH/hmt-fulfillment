'use client';

import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import { COURIERS } from '@/lib/crm/constants';

export function ShipmentEditForm({ shipment }) {
  const dialogRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
    const response = await fetch(`/api/crm/shipments/${shipment.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));
    setSaving(false);
    if (!response.ok) {
      setMessage(result.error || result.validation?.join(', ') || 'Could not update shipment.');
      return;
    }
    dialogRef.current?.close();
    window.location.reload();
  }

  const courierOptions = Array.from(new Set([
    shipment.courier_code,
    ...COURIERS.filter(courier => !['wix', 'manual'].includes(courier))
  ].filter(Boolean)));

  return <>
    <button className="button secondary" type="button" onClick={() => dialogRef.current?.showModal()}>Edit</button>
    <dialog className="editDialog" ref={dialogRef} onClose={() => setMessage('')}>
      <div className="editDialogHeader">
        <div><p className="eyebrow">Edit shipment</p><h2>{shipment.order_number || shipment.waybill || 'Shipment'}</h2></div>
        <button className="iconButton" type="button" title="Close" aria-label="Close" onClick={() => dialogRef.current?.close()}><X size={18} /></button>
      </div>
      <form className="formGrid editDialogForm" onSubmit={submit}>
        <label>
          <span>Courier</span>
          <select name="courier_code" defaultValue={shipment.courier_code || 'delhivery'}>
            {courierOptions.map(courier => <option value={courier} key={courier}>{courier.replaceAll('_', ' ')}</option>)}
          </select>
        </label>
        <label><span>AWB / tracking number</span><input name="waybill" defaultValue={shipment.waybill || ''} required /></label>
        <p className="muted full">Saving updates the shipment and order tracking links. It does not change the booking with the carrier.</p>
        <div className="toolbar full editDialogActions">
          <button type="button" className="secondary" onClick={() => dialogRef.current?.close()}>Cancel</button>
          <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
          {message ? <span className="muted full" role="alert">{message}</span> : null}
        </div>
      </form>
    </dialog>
  </>;
}
