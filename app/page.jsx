import Link from 'next/link';
import { AlertTriangle, MapPin, PackageCheck, RotateCcw, Search, TruckIcon } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { DeliveryProgress } from '@/components/dashboard/delivery-progress';
import { NeedsAttention } from '@/components/dashboard/needs-attention';
import { OrdersChart } from '@/components/dashboard/orders-chart';
import { QueueStats } from '@/components/dashboard/queue-stats';
import { RecentOrders } from '@/components/dashboard/recent-orders';
import { RevenueChart } from '@/components/dashboard/revenue-chart';
import { getDashboardSummary, listOrders } from '@/lib/crm/data';

export default async function DashboardPage() {
  const [summary, orders] = await Promise.all([
    getDashboardSummary(),
    listOrders({ limit: 8 })
  ]);

  const queues = [
    { label: 'Orders to pack', value: summary.ordersToPack, hint: 'Paid and waiting to be packed', href: '/packing', linkLabel: 'Open packing queue' },
    { label: 'Shipments to book', value: summary.shipmentsToBook, hint: 'Packed, no AWB yet', href: '/shipments', linkLabel: 'Book shipments' },
    { label: 'Pickup pending', value: summary.pickupPending, hint: 'Booked, courier not collected', href: '/pickup', linkLabel: 'View pickups' },
    { label: 'Open issues', value: summary.openIssues, hint: 'Reported issues and warranty cases', href: '/orders?status=issue_reported', linkLabel: 'Review issues', urgent: true }
  ];

  const exceptions = [
    { label: 'Open issues', hint: 'Customer reported a problem', count: summary.openIssues, href: '/orders?status=issue_reported', icon: AlertTriangle },
    { label: 'Failed deliveries', hint: 'Courier could not deliver', count: summary.failedPickups, href: '/shipments?tab=all&status=failed_delivery', icon: TruckIcon },
    { label: 'Returns (RTO)', hint: 'On the way back to the warehouse', count: summary.rtoCount, href: '/orders?status=rto', icon: RotateCcw }
  ];

  const deliveries = [
    { label: 'In transit', hint: 'Collected by the courier', value: summary.inTransit, icon: TruckIcon },
    { label: 'Out for delivery', hint: 'Arriving at the customer', value: summary.outForDelivery, icon: MapPin },
    { label: 'Delivered today', hint: 'Shipments marked delivered today', value: summary.deliveredToday, icon: PackageCheck }
  ];

  return (
    <AppShell>
      <header className="pageHeader">
        <div>
          <h1>Operations command center</h1>
          <p className="muted">What needs doing today, from packing to delivery.</p>
        </div>
        <div className="toolbar">
          <form className="searchField dashboardSearch" action="/orders" role="search">
            <Search aria-hidden="true" size={16} />
            <input name="q" placeholder="Search name, phone, order or AWB" aria-label="Search orders" />
          </form>
          <Link className="button" href="/shipments">Book shipments</Link>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-px border bg-border lg:grid-cols-4">
        <QueueStats stats={queues} />
        <OrdersChart data={summary.dailyOrders || []} />
        <RevenueChart data={summary.dailyOrders || []} />
        <RecentOrders orders={orders} />
        <NeedsAttention items={exceptions} />
        <DeliveryProgress items={deliveries} />
      </div>
    </AppShell>
  );
}
