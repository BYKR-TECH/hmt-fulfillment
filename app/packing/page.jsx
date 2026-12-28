import { AppShell } from '@/components/app-shell';
import { OrderFilters, OrderTable } from '@/components/order-table';
import { listOrders } from '@/lib/crm/data';
import { isUrgentDeliveryOrder } from '@/lib/crm/urgent-delivery';

export default async function PackingPage({ searchParams }) {
  const query = (await searchParams)?.q || '';
  const allOrders = await listOrders({ query, status: 'awaiting_packing', limit: 150 });
  // Customers who asked for faster delivery are packed first; otherwise keep the existing order.
  const orders = allOrders
    .filter(order => ['PAID', 'APPROVED', 'paid', 'approved'].includes(order.payment_status))
    .sort((a, b) => Number(isUrgentDeliveryOrder(b)) - Number(isUrgentDeliveryOrder(a)));
  return (
    <AppShell>
      <header className="pageHeader">
        <div>
          <h1>Packing queue</h1>
          <p className="muted">Paid orders waiting to be packed. Open an order to record parts, photos, weight and box size.</p>
        </div>
      </header>
      <section className="panel">
        <OrderFilters query={query} action="/packing" showStatus={false} showSource={false} />
        <OrderTable orders={orders} />
      </section>
    </AppShell>
  );
}
