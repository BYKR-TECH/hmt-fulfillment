import Link from 'next/link';
import { AppShell } from '@/components/app-shell';
import { OrderFilters, OrderTable } from '@/components/order-table';
import { listOrdersPage } from '@/lib/crm/data';

export const dynamic = 'force-dynamic';

export default async function WixOrdersPage({ searchParams }) {
  const params = await searchParams;
  const query = params?.q || '';
  const { orders, total, page, pageSize, pageCount } = await listOrdersPage({ query, source: 'wix', page: params?.page || 1, pageSize: 50 });
  const pageHref = target => {
    const search = new URLSearchParams();
    if (query) search.set('q', query);
    search.set('page', String(target));
    return `/wix-orders?${search.toString()}`;
  };

  return (
    <AppShell>
      <header className="pageHeader">
        <div>
          <h1>Wix orders</h1>
          <p className="muted">Orders from the old Wix store, saved here so customer questions can be answered without Wix.</p>
        </div>
      </header>
      <section className="panel">
        <OrderFilters action="/wix-orders" query={query} showStatus={false} showSource={false} />
        <OrderTable orders={orders} basePath="/wix-orders" showYear />
        <nav className="orderPagination" aria-label="Wix order pages">
          <span>{total ? `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total} orders` : '0 orders'}</span>
          <div>
            {page > 1 ? <Link className="button secondary" href={pageHref(page - 1)}>Previous</Link> : null}
            <span>Page {page} of {pageCount}</span>
            {page < pageCount ? <Link className="button secondary" href={pageHref(page + 1)}>Next</Link> : null}
          </div>
        </nav>
      </section>
    </AppShell>
  );
}
