'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';

export function WooRefreshButton() {
  const router = useRouter();
  const [state, setState] = useState({ running: false, message: '', failed: false });

  async function refreshWooOrders() {
    if (state.running) return;
    setState({ running: true, message: '', failed: false });

    try {
      const response = await fetch('/api/integrations/woocommerce/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'manual-refresh', force: true, latest: true })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.ok === false) {
        throw new Error(result.error || 'WooCommerce refresh failed.');
      }
      router.refresh();
      setState({
        running: false,
        failed: false,
        message: result.skipped
          ? `Skipped: ${String(result.reason || 'already up to date').replaceAll('-', ' ')}`
          : `Checked ${result.pulled ?? 0}; updated ${result.persisted ?? 0}`
      });
    } catch (error) {
      setState({ running: false, failed: true, message: error.message || 'Refresh failed.' });
    }
  }

  return (
    <div className="headerAction">
      <button type="button" className="secondary" onClick={refreshWooOrders} disabled={state.running}>
        <RefreshCw size={16} aria-hidden="true" />
        <span>{state.running ? 'Refreshing WooCommerce…' : 'Refresh WooCommerce orders'}</span>
      </button>
      {state.message ? (
        <span className={state.failed ? 'sidebarSyncStatus dangerText' : 'sidebarSyncStatus'} role="status">
          {state.message}
        </span>
      ) : null}
    </div>
  );
}
