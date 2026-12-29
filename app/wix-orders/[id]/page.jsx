import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { CopyButton } from '@/components/copy-button';
import { OrderTotals } from '@/components/order-contents';
import { StatusPill } from '@/components/status-pill';
import { formatCurrency } from '@/lib/crm/data';
import { getWixOrder } from '@/lib/crm/wix-orders';

export const dynamic = 'force-dynamic';

export default async function WixOrderPage({ params }) {
  const { id } = await params;
  const detail = await getWixOrder(id);
  if (!detail) notFound();
  const { order, record, payment } = detail;
  const money = value => (value === null ? 'Not recorded' : formatCurrency(value, order.currency));
  const shipTo = [order.shipping_name, order.shipping_phone, order.shipping_address_line1, order.shipping_address_line2,
    [order.shipping_city, order.shipping_state, order.shipping_pincode].filter(Boolean).join(', '), order.shipping_country].filter(Boolean);
  const billTo = [order.billing_name, order.billing_company, order.billing_phone, order.billing_address_line1, order.billing_address_line2,
    [order.billing_city, order.billing_state, order.billing_pincode].filter(Boolean).join(', '), order.billing_country].filter(Boolean);
  // Shipments booked in Ops later (for example a replacement) that Wix never knew about.
  const wixTracking = new Set(record.fulfillments.map(item => item.trackingNumber).filter(Boolean));
  const opsShipments = (detail.shipments || []).filter(item => item.waybill && !wixTracking.has(item.waybill));

  return (
    <AppShell>
      <header className="pageHeader odHeader">
        <div>
          <Link className="odBack" href="/wix-orders" prefetch={false}>← Wix orders</Link>
          <div className="odTitle">
            <h1>Wix order {order.order_number}</h1>
            <StatusPill value={order.internal_status} />
          </div>
          <p className="muted">{[order.customer_name, `Placed ${formatDateTime(order.order_date)}`, formatCurrency(order.order_value, order.currency)].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="toolbar">
          <a className="button secondary" href={`/api/crm/orders/${order.id}/invoice`} target="_blank" rel="noreferrer">Invoice</a>
          <Link className="button secondary" href={`/orders/${order.id}`} prefetch={false}>Edit or book a replacement</Link>
        </div>
      </header>

      {record.archivedAt ? null : <p className="odNotice danger" role="alert">Payment, refund and tracking records have not been saved from Wix for this order yet.</p>}

      <div className="odColumns">
        <div>
          <section className="panel" aria-labelledby="wix-items">
            <div className="panelHeader"><h2 id="wix-items">Items</h2></div>
            <div className="tableWrap">
              <table className="contentsTable">
                <thead><tr><th>Item</th><th>SKU</th><th>Qty</th><th>Price</th><th>Line total</th></tr></thead>
                <tbody>
                  {record.items.map(item => (
                    <tr key={item.id}>
                      <td><strong>{item.name}</strong>{item.options.map(option => <p className="muted" key={option}>{option}</p>)}</td>
                      <td>{item.sku || '-'}</td>
                      <td>{item.quantity}{item.refundedQuantity ? <p className="muted">{item.refundedQuantity} refunded</p> : null}</td>
                      <td>{money(item.unitPrice)}</td>
                      <td>{money(item.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="panelBody odTotals"><OrderTotals order={order} /></div>
            {record.coupons.length || record.fees.length || record.buyerNote || record.customFields.length || order.notes ? (
              <dl className="panelBody odFacts">
                {record.coupons.map((item, index) => <Fact key={`coupon-${index}`} label="Discount applied">{[item.name, item.amount === null ? '' : money(item.amount)].filter(Boolean).join(' · ')}</Fact>)}
                {record.fees.map((item, index) => <Fact key={`fee-${index}`} label={item.name}>{money(item.amount)}</Fact>)}
                {record.customFields.map((item, index) => <Fact key={`field-${index}`} label={item.label} wide={item.value.length > 40}>{item.value}</Fact>)}
                {record.buyerNote ? <Fact label="Customer note" wide>{record.buyerNote}</Fact> : null}
                {order.notes ? <Fact label="Ops note" wide>{order.notes}</Fact> : null}
              </dl>
            ) : null}
          </section>

          <section className="panel" aria-labelledby="wix-payments">
            <div className="panelHeader"><h2 id="wix-payments">Payments and refunds</h2></div>
            <div className="panelBody odStack">
              <dl className="odFacts">
                <Fact label="Status"><StatusPill value={order.payment_status || 'not_set'} /></Fact>
                <Fact label="Paid">{payment ? money(payment.paid_amount) : ''}</Fact>
                <Fact label="Refunded">{payment ? money(payment.refunded_amount) : ''}</Fact>
              </dl>
              {record.payments.map(item => (
                <dl className="odFacts odBlock" key={item.id}>
                  <Fact label="Payment">{money(item.amount)}</Fact>
                  <Fact label="Result">{item.status ? <StatusPill value={item.status} /> : ''}</Fact>
                  <Fact label="Paid through">{[item.provider, item.method].filter(Boolean).join(' · ') || (item.offline ? 'Offline' : '')}</Fact>
                  <Fact label="Date">{formatDateTime(item.createdAt)}</Fact>
                  <Fact label="Provider transaction ID"><Copyable value={item.providerTransactionId} label="provider transaction ID" /></Fact>
                  <Fact label="Wix transaction ID"><Copyable value={item.gatewayTransactionId} label="Wix transaction ID" /></Fact>
                </dl>
              ))}
              {record.refunds.map(item => (
                <dl className="odFacts odBlock" key={item.id}>
                  <Fact label="Refund">{money(item.amount)}</Fact>
                  <Fact label="Result">{item.statuses.join(', ')}</Fact>
                  <Fact label="Made">{item.manual ? 'Outside Wix' : 'Through Wix'}</Fact>
                  <Fact label="Date">{formatDateTime(item.createdAt)}</Fact>
                  {item.items.length ? <Fact label="Items" wide>{item.items.join(', ')}</Fact> : null}
                  {item.reason ? <Fact label="Reason" wide>{item.reason}</Fact> : null}
                </dl>
              ))}
            </div>
          </section>

          <section className="panel" aria-labelledby="wix-shipping">
            <div className="panelHeader"><h2 id="wix-shipping">Shipping</h2></div>
            <div className="panelBody odStack">
              <dl className="odFacts">
                <Fact label="Customer chose">{order.selected_shipping_title}</Fact>
                <Fact label="Fulfilment"><StatusPill value={order.fulfillment_status || 'not_fulfilled'} /></Fact>
                {record.deliveryInstructions ? <Fact label="Delivery instructions" wide>{record.deliveryInstructions}</Fact> : null}
              </dl>
              {record.fulfillments.map(item => (
                <dl className="odFacts odBlock" key={item.id}>
                  <Fact label="Courier">{item.courier}</Fact>
                  <Fact label="Tracking number"><Copyable value={item.trackingNumber} label="tracking number" /></Fact>
                  <Fact label="Fulfilled">{formatDateTime(item.createdAt)}</Fact>
                  <Fact label="Tracking">{item.trackingUrl ? <a href={item.trackingUrl} target="_blank" rel="noreferrer">Open tracking</a> : ''}</Fact>
                </dl>
              ))}
              {opsShipments.map(item => (
                <dl className="odFacts odBlock" key={item.id}>
                  <Fact label="Courier (booked in Ops)">{item.courier_code}</Fact>
                  <Fact label="Tracking number"><Copyable value={item.waybill} label="tracking number" /></Fact>
                  <Fact label="Status"><StatusPill value={item.status || 'not_set'} /></Fact>
                </dl>
              ))}
            </div>
          </section>
        </div>

        <div>
          <section className="panel" aria-labelledby="wix-customer">
            <div className="panelHeader"><h2 id="wix-customer">Customer</h2></div>
            <div className="panelBody odStack">
              <section className="odBlock">
                <div className="odBlockHead"><h3>Contact</h3></div>
                <p><strong>{order.customer_name || 'No name'}</strong></p>
                {order.phone ? <p className="odCopyRow"><a href={`tel:${order.phone.replace(/[^\d+]/g, '')}`}>{order.phone}</a><CopyButton value={order.phone} label="phone number" /></p> : null}
                {order.email ? <p className="odCopyRow"><a href={`mailto:${order.email}`}>{order.email}</a><CopyButton value={order.email} label="email" /></p> : null}
                {order.buyer_gst ? <p>{order.buyer_gst_type || 'Tax ID'}: {order.buyer_gst}</p> : null}
              </section>
              <Address title="Ship to" lines={shipTo} />
              <Address title="Bill to" lines={billTo} />
            </div>
          </section>

          <section className="panel" aria-labelledby="wix-activity">
            <div className="panelHeader"><h2 id="wix-activity">Wix activity</h2></div>
            <div className="panelBody">
              <ol className="timeline odHistory">
                {record.activity.map(item => (
                  <li className="timelineItem" key={item.id}>
                    <strong>{item.label}</strong>
                    <small>{[formatDateTime(item.createdAt), item.author].filter(Boolean).join(' · ')}</small>
                    {item.comment ? <p>{item.comment}</p> : null}
                  </li>
                ))}
              </ol>
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}

function Fact({ label, wide = false, children }) {
  return <div className={wide ? 'wide' : undefined}><dt>{label}</dt><dd>{children || <span className="muted">Not recorded</span>}</dd></div>;
}

function Copyable({ value, label }) {
  return value ? <span className="odCopyRow">{value}<CopyButton value={value} label={label} /></span> : <span className="muted">Not recorded</span>;
}

function Address({ title, lines }) {
  return (
    <section className="odBlock">
      <div className="odBlockHead"><h3>{title}</h3></div>
      {lines.length ? <address>{lines.map((line, index) => <span key={index}>{line}</span>)}</address> : <p className="muted">Not recorded</p>}
    </section>
  );
}

function formatDateTime(value) {
  return value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) : '';
}
