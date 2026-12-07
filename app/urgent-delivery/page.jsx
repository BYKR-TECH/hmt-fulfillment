import Link from 'next/link';
import { AppShell } from '@/components/app-shell';
import { StatusPill } from '@/components/status-pill';
import { getUrgentDeliveryBoard } from '@/lib/crm/urgent-delivery';

export const dynamic = 'force-dynamic';

function formatWhen(value) {
  return value ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
}

export default async function UrgentDeliveryPage() {
  // Opening this page also refreshes the order badges, so ops never waits for
  // the next automation run after a chat is labelled or unlabelled.
  const { requests, error } = await getUrgentDeliveryBoard({ syncTags: true });
  const withOrders = requests.filter(request => request.orders.length);
  const withoutOrders = requests.filter(request => !request.orders.length);
  return (
    <AppShell>
      <header className="pageHeader">
        <div>
          <p className="eyebrow">Customers</p>
          <h1>Need it sooner</h1>
          <p className="muted">Customers who asked in Chatwoot for faster delivery. Their open orders are badged and packed first. Remove the urgent-delivery label in Chatwoot once handled.</p>
        </div>
      </header>
      {error ? <section className="panel"><div className="panelBody"><span className="dangerText">{error}</span></div></section> : null}
      <RequestTable title={`With open orders (${withOrders.length})`} requests={withOrders} empty="No customer with an open order is waiting." />
      <RequestTable title={`No open order found (${withoutOrders.length})`} note="Already shipped, not ordered yet, or ordered with a different phone or email." requests={withoutOrders} empty="None." />
    </AppShell>
  );
}

function RequestTable({ title, note, requests, empty }) {
  return (
    <section className="panel">
      <div className="panelHeader">
        <div>
          <h2>{title}</h2>
          {note ? <p className="muted">{note}</p> : null}
        </div>
      </div>
      <div className="tableWrap">
        <table>
          <thead>
            <tr>
              <th>Customer</th>
              <th>What they asked</th>
              <th>Open orders</th>
              <th>Chat</th>
            </tr>
          </thead>
          <tbody>
            {requests.map(request => (
              <tr key={request.conversationId}>
                <td>
                  <strong>{request.name || request.phone || request.email || 'Unknown customer'}</strong>
                  {request.phone ? <span className="subtle">{request.phone}</span> : null}
                  {request.email ? <span className="subtle">{request.email}</span> : null}
                </td>
                <td>
                  {request.lastMessage ? `“${request.lastMessage}”` : '-'}
                  <span className="subtle">
                    {request.isRequestMessage ? `Asked ${formatWhen(request.lastActivityAt)}` : `Latest message · ${formatWhen(request.lastActivityAt)}`}
                  </span>
                </td>
                <td>
                  {request.orders.length ? (
                    <div className="statusStack">
                      {request.orders.map(order => (
                        <span key={order.id}>
                          <Link href={`/orders/${order.id}`}><strong>{order.order_number}</strong></Link>{' '}
                          <StatusPill value={order.internal_status} />
                        </span>
                      ))}
                    </div>
                  ) : <span className="subtle">-</span>}
                </td>
                <td>
                  <a className="subtle" href={request.url} target="_blank" rel="noreferrer">Open in Chatwoot</a>
                </td>
              </tr>
            ))}
            {requests.length ? null : <tr><td colSpan={4} className="empty">{empty}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
