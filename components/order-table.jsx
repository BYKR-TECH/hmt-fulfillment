import Link from 'next/link';
import { Search } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { formatCurrency } from '@/lib/crm/data';
import { isUrgentDeliveryOrder } from '@/lib/crm/urgent-delivery';
import { STATUS_FILTERS } from '@/lib/crm/constants';
import { orderListCustomerDetails } from '@/lib/crm/order-display';
import { normalizedContents } from './order-contents';
import { QuickBookButton } from './quick-book-button';
import { StatusPill } from './status-pill';

export function OrderFilters({ query = '', status = '', source = '', action = '/orders', showStatus = true, showSource = true, hiddenFields = {} }) {
  return (
    <form className="filters" action={action}>
      {Object.entries(hiddenFields).map(([name, value]) => <input type="hidden" name={name} value={value} key={name} />)}
      <label>
        <span>Search</span>
        <div className="searchField">
          <Search size={16} aria-hidden="true" />
          <input name="q" defaultValue={query} placeholder="Name, phone, order, AWB" />
        </div>
      </label>
      {showStatus ? (
      <label>
        <span>Status</span>
        <select name="status" defaultValue={status}>
          <option value="">All statuses</option>
          {STATUS_FILTERS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select>
      </label>
      ) : null}
      {showSource ? (
      <label>
        <span>Source</span>
        <select name="source" defaultValue={source}>
          <option value="">All sources</option>
          <option value="wix">Wix</option>
          <option value="woocommerce">WooCommerce</option>
          <option value="manual">Manual</option>
        </select>
      </label>
      ) : null}
      <label>
        <span>&nbsp;</span>
        <button type="submit">Apply</button>
      </label>
    </form>
  );
}

const SOURCE_LABELS = { wix: 'Wix', woocommerce: 'WooCommerce', manual: 'Manual' };
const PAID = new Set(['PAID', 'APPROVED', 'paid', 'approved']);

function orderDate(value, showYear) {
  return value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(showYear ? { year: 'numeric' } : {}) }) : '';
}

export function OrderTable({ orders, showQuickBook = false, basePath = '/orders', showYear = false }) {
  const columns = showQuickBook ? 7 : 6;
  return (
    <Table className="min-w-[860px]">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="ps-6">Order</TableHead>
          <TableHead>Customer</TableHead>
          <TableHead>Items</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Shipping</TableHead>
          <TableHead className={showQuickBook ? 'text-right' : 'pe-6 text-right'}>Total</TableHead>
          {showQuickBook ? <TableHead className="pe-6">Quick book</TableHead> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {orders.map(order => {
          const items = normalizedContents(order);
          const [first] = items;
          const customer = orderListCustomerDetails(order);
          const extra = items.length - 1;
          const location = [order.city, order.state].filter(Boolean).join(', ');
          const tracking = [order.courier, order.awb_number].filter(Boolean).join(' · ');
          return (
            <TableRow key={order.id} className="align-top">
              <TableCell className="ps-6">
                <Link className="font-medium hover:underline" href={`${basePath}/${order.id}`} prefetch={false}>
                  {order.order_number || order.external_order_id}
                </Link>
                <p className="text-muted-foreground text-xs">
                  {[SOURCE_LABELS[order.source] || order.source, orderDate(order.order_date, showYear)].filter(Boolean).join(' · ')}
                </p>
                {isUrgentDeliveryOrder(order) ? (
                  <Badge variant="destructive" className="mt-1" title="Customer asked in Chatwoot for faster delivery">Needs it sooner</Badge>
                ) : null}
              </TableCell>
              <TableCell className="max-w-52">
                <p className="truncate font-medium">{customer.recipientName}</p>
                {customer.billedTo ? <p className="truncate text-muted-foreground text-xs">Billed to {customer.billedTo}</p> : null}
                {customer.phone ? <p className="text-xs"><a className="hover:underline" href={`tel:${customer.phone.replace(/[^\d+]/g, '')}`}>{customer.phone}</a></p> : null}
                {location ? <p className="truncate text-muted-foreground text-xs">{location}</p> : null}
              </TableCell>
              <TableCell className="max-w-64">
                <p className="truncate">{first.name}</p>
                {first.quantity > 1 || extra > 0 ? (
                  <p className="text-muted-foreground text-xs">
                    {[first.quantity > 1 ? `Qty ${first.quantity}` : '', extra > 0 ? `+${extra} more ${extra === 1 ? 'item' : 'items'}` : ''].filter(Boolean).join(' · ')}
                  </p>
                ) : null}
              </TableCell>
              <TableCell>
                <StatusPill value={order.internal_status} />
              </TableCell>
              <TableCell className="max-w-56">
                <StatusPill value={order.shipment_status || 'not_booked'} />
                {tracking ? (
                  <p className="mt-1 truncate text-muted-foreground text-xs">
                    {order.tracking_url ? <a className="hover:underline" href={order.tracking_url} target="_blank" rel="noreferrer">{tracking}</a> : tracking}
                  </p>
                ) : null}
                {order.wix_fulfillment_error ? <p className="mt-1 truncate text-destructive text-xs" title={order.wix_fulfillment_error}>{order.wix_fulfillment_error}</p> : null}
              </TableCell>
              <TableCell className={showQuickBook ? 'text-right' : 'pe-6 text-right'}>
                <p className="font-medium tabular-nums">{formatCurrency(order.order_value, order.currency)}</p>
                {PAID.has(order.payment_status) ? null : <StatusPill value={order.payment_status || 'not_paid'} />}
              </TableCell>
              {showQuickBook ? <TableCell className="pe-6"><QuickBookButton order={order} /></TableCell> : null}
            </TableRow>
          );
        })}
        {orders.length ? null : (
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={columns} className="h-32 text-center text-muted-foreground">No orders match these filters.</TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}
