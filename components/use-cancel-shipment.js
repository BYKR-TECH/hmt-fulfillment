'use client';

import { useState } from 'react';
import { shipmentCancellationPrompt } from '@/lib/crm/shipment-cancellation.js';

export function useCancelShipment({ orderId, shipment, onCancelled }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function request(scope) {
    try {
      const response = await fetch(`/api/crm/orders/${orderId}/shipments/${shipment.id}/cancel`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scope })
      });
      return await response.json();
    } catch {
      return { ok: false, error: 'No response from Ops. Refresh and check the shipment status before trying again.' };
    }
  }

  async function cancel() {
    if (!window.confirm(shipmentCancellationPrompt(shipment))) return;
    setBusy(true);
    setMessage('');
    let result = await request('default');
    // The courier refused: cancelling our record alone is a separate decision.
    if (!result.ok && result.can_cancel_in_ops
      && window.confirm(`${result.error}\n\n${shipmentCancellationPrompt(shipment, 'ops')}`)) {
      result = await request('ops');
    }
    setBusy(false);
    setMessage(result.message || result.error || 'Cancellation request finished.');
    if (result.ok) onCancelled();
  }

  return { cancel, cancelling: busy, cancelMessage: message };
}
