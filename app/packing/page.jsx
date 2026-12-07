import Link from 'next/link';
import { AppShell } from '@/components/app-shell';
import { OrderFilters, OrderTable } from '@/components/order-table';
import { StatusPill } from '@/components/status-pill';
import { listOrders } from '@/lib/crm/data';
import { getUrgentDeliveryBoard, isUrgentDeliveryOrder } from '@/lib/crm/urgent-delivery';

export default async function PackingPage({ searchParams }) {
  const query = (await searchParams)?.q || '';
  const [allOrders, urgent] = await Promise.all([
    listOrders({ query, status: 'awaiting_packing', limit: 150 }),
    getUrgentDeliveryBoard()
  ]);
  // Customers who asked for faster delivery are packed first; otherwise keep the existing order.
  const orders = allOrders
    .filter(order => ['PAID', 'APPROVED', 'paid', 'approved'].includes(order.payment_status))
    .sort((a, b) => Number(isUrgentDeliveryOrder(b)) - Number(isUrgentDeliveryOrder(a)));
  return (
    <AppShell>
      <header className="pageHeader">
        <div>
          <p className="eyebrow">Packing</p>
          <h1>Daily packing queue</h1>
          <p className="muted">Tablet-friendly checklist flow for parts, photos, package weight, dimensions, and pickup readiness.</p>
        </div>
      </header>
      <UrgentDeliveryPanel board={urgent} />
      <section className="panel">
        <OrderFilters query={query} action="/packing" showStatus={false} showSource={false} />
        <OrderTable orders={orders} />
      </section>
    </AppShell>
  );
}

function formatWhen(value) {
  return value ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
}

function UrgentDeliveryPanel({ board }) {
  const { requests, error } = board;
  if (!requests.length && !error) return null;
  return (
    <section className="panel">
      <div className="panelHeader">
        <div>
          <h2>Need it sooner ({requests.length})</h2>
          <p className="muted">Customers who asked in Chatwoot for faster delivery. Remove the urgent-delivery label in Chatwoot once handled.</p>
        </div>
      </div>
      {error ? <div className="panelBody"><span className="dangerText">Could not load urgent requests from Chatwoot: {error}</span></div> : null}
      {requests.length ? (
        <div className="tableWrap">
          <table>
            <thead>
              <tr>
                <th>Customer</th>
                <th>Latest message</th>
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
                    <span className="subtle">{formatWhen(request.lastActivityAt)}</span>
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
                    ) : <span className="subtle">No open order found for this customer</span>}
                  </td>
                  <td>
                    <a className="subtle" href={request.url} target="_blank" rel="noreferrer">Open in Chatwoot</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
