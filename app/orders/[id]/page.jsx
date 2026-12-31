import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { OrderDetailForm } from '@/components/order-detail-form';
import { OrderContents, OrderTotals } from '@/components/order-contents';
import { OrderStatusControl } from '@/components/order-status-control';
import { ShipmentForm } from '@/components/shipment-form';
import { ShipmentActions } from '@/components/shipment-actions';
import { ShippingLabelUpload } from '@/components/shipping-label-upload';
import { StatusPill } from '@/components/status-pill';
import { CopyButton } from '@/components/copy-button';
import { Disclosure } from '@/components/disclosure';
import { formatCurrency, getOrder, shipmentFailureReason } from '@/lib/crm/data';
import { isClosed, labelFor, nextTicketAction, TICKET_STATUSES } from '@/lib/crm/ticket-rules';
import { ticketsForOrder } from '@/lib/crm/tickets';
import { getCrmSettings } from '@/lib/crm/data-settings';
import { activeOutboundShipment, historyChange, isPaidOrder, nextOrderStep, paidAmount } from '@/lib/crm/order-page';

const RECENT_HISTORY = 6;

export default async function OrderDetailPage({ params, searchParams }) {
  const { id } = await params;
  const noticeParams = await searchParams;
  const [detail, crmSettings] = await Promise.all([getOrder(id), getCrmSettings()]);
  if (!detail) notFound();
  const { order } = detail;
  const tickets = await ticketsForOrder(order.id);
  const chatwootUrl = order.chatwoot_conversation_id
    ? `${process.env.CHATWOOT_BASE_URL || 'https://app.chatwoot.com'}/app/accounts/${process.env.CHATWOOT_ACCOUNT_ID || ''}/conversations/${order.chatwoot_conversation_id}`
    : '';
  const paid = isPaidOrder(order);
  // A paid order may need additional shipment legs after its original fulfillment
  // (for example, a replacement, reverse pickup, or RTO). Keep booking available
  // for those orders; cancelled and unpaid orders remain ineligible.
  const canBookShipment = paid && ![order.internal_status, order.status].some(status => ['cancelled', 'canceled', 'not_paid', 'merged'].includes(String(status || '').trim().toLowerCase().replaceAll('-', '_').replaceAll(' ', '_')));
  const shipments = [...(detail.shipments || [])].sort((a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0));
  const latestShipment = [...shipments].filter(shipment => shipment.direction !== 'reverse').sort((a, b) => new Date(b.created_at || b.updated_at || 0) - new Date(a.created_at || a.updated_at || 0))[0] || null;
  const recipient = order.shipping_name || order.customer_name;
  const recipientPhone = order.shipping_phone || order.phone;
  const shippingLines = [
    order.shipping_address_line1 || order.address_line1,
    order.shipping_address_line2 || order.address_line2,
    [order.shipping_city || order.city, order.shipping_state || order.state, order.shipping_pincode || order.pincode].filter(Boolean).join(', '),
    order.shipping_country || order.country
  ].filter(Boolean);
  const billingLines = [
    order.billing_name,
    order.billing_company,
    order.billing_phone,
    order.billing_address_line1,
    order.billing_address_line2,
    [order.billing_city, order.billing_state, order.billing_pincode].filter(Boolean).join(', '),
    order.billing_country
  ].filter(Boolean);
  const trackingUrl = order.tracking_url || '';
  const awb = order.awb_number || '';
  const courier = order.courier || latestShipment?.courier_code || latestShipment?.courier || '';
  const labelUrl = order.label_url || latestShipment?.label_url || (latestShipment?.id && latestShipment?.courier_code === 'delhivery' ? `/api/crm/shipments/${latestShipment.id}/label-file` : '');
  const labelError = order.label_error || latestShipment?.label_error || '';
  const deliveryMode = deliveryModeDetails(order.delivery_method);
  const nextStep = nextOrderStep({ order, shipments });
  const paidTotal = paidAmount(order, detail.payment);
  const bookingOpen = order.internal_status === 'replacement_required' || !(activeOutboundShipment(shipments) || (!shipments.length && awb));
  const awbHasShipment = shipments.some(shipment => (shipment.waybill || shipment.awb_number) === awb);
  const history = [...(detail.timeline || [])].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  const notice = noticeParams?.error || (noticeParams?.shipment === 'booked' ? 'Shipment booked' : noticeParams?.shipment || noticeParams?.label ? 'Label generated' : '');

  return (
    <AppShell>
      <header className="pageHeader odHeader">
        <div>
          <Link className="odBack" href="/orders" prefetch={false}>← All orders</Link>
          <div className="odTitle">
            <h1>Order {order.order_number || order.external_order_id}</h1>
            <StatusPill value={order.internal_status} />
          </div>
          <p className="muted">{[order.customer_name, order.bike_model, formatCurrency(order.order_value, order.currency)].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="toolbar">
          {trackingUrl ? <a className="button secondary" href={trackingUrl} target="_blank" rel="noreferrer">Track</a> : null}
          {chatwootUrl ? <a className="button secondary" href={chatwootUrl} target="_blank" rel="noreferrer">Open chat</a> : null}
          <details className="odMenu">
            <summary className="button secondary">Documents</summary>
            <div className="odMenuPanel">
              <a href={`/api/crm/orders/${order.id}/invoice`} target="_blank" rel="noreferrer">Invoice</a>
              <a href={`/api/crm/orders/${order.id}/invoice?format=international-label`} target="_blank" rel="noreferrer">10×15 invoice</a>
              {labelUrl ? <a href={labelUrl} target="_blank" rel="noreferrer">Shipping label</a> : null}
              <ShippingLabelUpload orderId={order.id} shipments={shipments} />
            </div>
          </details>
        </div>
      </header>

      {notice ? <p className={`odNotice ${noticeParams?.error ? 'danger' : 'ok'}`} role={noticeParams?.error ? 'alert' : 'status'}>{notice}</p> : null}

      <section className={`odNext ${nextStep.tone}`} aria-labelledby="next-step-heading">
        <div>
          <p className="eyebrow">Next step</p>
          <h2 id="next-step-heading">{nextStep.title}</h2>
          <p>{nextStep.detail}</p>
        </div>
        {nextStep.href ? <a className="button" href={nextStep.href}>{nextStep.action}</a> : null}
      </section>

      {order.wix_fulfillment_error ? <p className="odNotice danger" role="alert"><strong>Wix sync error:</strong> {order.wix_fulfillment_error}</p> : null}
      {labelError ? <p className="odNotice danger" role="alert"><strong>Label error:</strong> {labelError}</p> : null}

      <nav className="odNav" aria-label="Order sections">
        <a href="#order">Order</a>
        <a href="#shipping">Shipping</a>
        <a href="#history">History</a>
        <a href="#status">Change status</a>
      </nav>

      <div className="odColumns" id="order">
        <div>
          <section className="panel" aria-labelledby="contents-heading">
            <div className="panelHeader"><h2 id="contents-heading">Order contents</h2><OrderDetailForm order={order} section="order" /></div>
            <OrderContents order={order} items={detail.items} />
            <div className="panelBody odTotals"><OrderTotals order={order} /></div>
            <dl className="panelBody odFacts">
              <Fact label="Bike">{order.bike_model}</Fact>
              <Fact label="Source">{order.source}</Fact>
              <Fact label="Assigned to">{order.assigned_operator}</Fact>
              <Fact label="Tags">{order.tags?.join(', ')}</Fact>
              {order.notes ? <Fact label="Order note" wide>{order.notes}</Fact> : null}
            </dl>
          </section>

          <section className="panel" id="payment" aria-labelledby="payment-heading">
            <div className="panelHeader"><h2 id="payment-heading">Payment</h2><OrderDetailForm order={order} section="payment" /></div>
            <dl className="panelBody odFacts">
              <Fact label="Status"><StatusPill value={detail.payment?.payment_status || order.payment_status || 'not_set'} /></Fact>
              <Fact label="Order value">{formatCurrency(order.order_value, order.currency)}</Fact>
              <Fact label="Paid">{paidTotal === null ? 'Not recorded' : formatCurrency(paidTotal, detail.payment?.currency || order.currency)}</Fact>
              {Number(detail.payment?.refunded_amount) > 0 ? <Fact label="Refunded">{formatCurrency(detail.payment.refunded_amount, detail.payment.currency || order.currency)}</Fact> : null}
              <Fact label="Method">{detail.payment?.payment_method}</Fact>
              <Fact label="Transaction">{detail.payment?.transaction_ref}</Fact>
            </dl>
          </section>
        </div>

        <section className="panel" aria-labelledby="customer-heading">
          <div className="panelHeader"><h2 id="customer-heading">Customer and delivery</h2></div>
          <div className="panelBody odStack">
            <Block title="Contact" edit={<OrderDetailForm order={order} section="customer" />}>
              <p><strong>{order.customer_name || 'No name'}</strong></p>
              {order.phone ? <p className="odCopyRow"><a href={telHref(order.phone)}>{order.phone}</a><CopyButton value={order.phone} label="phone number" /></p> : <p className="muted">No phone number</p>}
              {order.email ? <p className="odCopyRow"><a href={`mailto:${order.email}`}>{order.email}</a><CopyButton value={order.email} label="email" /></p> : null}
              {order.buyer_gst ? <p>{order.buyer_gst_type || 'Tax ID'}: {order.buyer_gst}</p> : null}
              {order.last_communication_at ? <p className="muted">Last message {formatDateTime(order.last_communication_at)}</p> : null}
            </Block>
            <Block title="Ship to" edit={<OrderDetailForm order={order} section="addresses" />}>
              {shippingLines.length ? (
                <div className="odCopyRow">
                  <address>{[recipient, recipientPhone, ...shippingLines].filter(Boolean).map((line, index) => <span key={index}>{line}</span>)}</address>
                  <CopyButton value={[recipient, recipientPhone, ...shippingLines].filter(Boolean).join('\n')} label="shipping address" />
                </div>
              ) : <p className="dangerText">Address required</p>}
            </Block>
            <Block title="Bill to">
              {order.billing_address_line1 ? <address>{billingLines.map((line, index) => <span key={index}>{line}</span>)}</address> : <p className="muted">Same as shipping or not provided</p>}
            </Block>
            <Block title="Kit handoff" edit={<OrderDetailForm order={order} section="delivery" />}>
              <p><strong>{deliveryMode.label}</strong></p>
              <p className="muted">{deliveryMode.description}</p>
            </Block>
          </div>
        </section>
      </div>

      <section className="panel" id="shipping" aria-labelledby="shipping-heading">
        <div className="panelHeader"><h2 id="shipping-heading">Shipping</h2></div>
        <div className="panelBody odStack">
          <dl className="odFacts">
            <Fact label="Customer chose">{[order.selected_shipping_title, order.shipping_amount ? formatCurrency(order.shipping_amount, order.currency) : ''].filter(Boolean).join(' · ')}</Fact>
            <Fact label="Store fulfillment"><StatusPill value={order.wix_fulfillment_status || order.fulfillment_status || 'not_fulfilled'} /></Fact>
            {order.wix_fulfillment_id ? <Fact label="Wix fulfillment ID">{order.wix_fulfillment_id}</Fact> : null}
            {order.wix_fulfillment_synced_at ? <Fact label="Last synced">{formatDateTime(order.wix_fulfillment_synced_at)}</Fact> : null}
            {awb && !awbHasShipment ? <Fact label="Courier and AWB"><span className="odCopyRow">{[courier, awb].filter(Boolean).join(' · ')}<CopyButton value={awb} label="AWB" /></span></Fact> : null}
          </dl>

          {shipments.length ? (
            <ul className="odShipments" aria-label="Shipments">
              {shipments.map(shipment => <ShipmentCard key={shipment.id || `${shipment.waybill}-${shipment.created_at}`} order={order} shipment={shipment} />)}
            </ul>
          ) : awb ? null : <p className="muted odFlush">No shipments yet.</p>}

          {canBookShipment ? (
            <Disclosure id="booking" title={shipments.length || awb ? 'Book another shipment' : 'Book a shipment'} defaultOpen={bookingOpen}>
              <ShipmentForm order={order} shipments={shipments} packageDefaults={crmSettings.shipment_defaults.domestic} pickupLocation={crmSettings.pickup_defaults.pickupLocation} />
            </Disclosure>
          ) : <p className="muted odFlush" id="booking">Shipment booking is not available for this order status.</p>}
        </div>
      </section>

      <div className="odColumns">
        <section className="panel" id="history" aria-labelledby="history-heading">
          <div className="panelHeader"><h2 id="history-heading">History</h2></div>
          <div className="panelBody odStack">
            {history.length ? <HistoryList items={history.slice(0, RECENT_HISTORY)} /> : <p className="muted odFlush">Activity will appear here automatically.</p>}
            {history.length > RECENT_HISTORY ? <Disclosure title={`Show ${history.length - RECENT_HISTORY} older updates`}><HistoryList items={history.slice(RECENT_HISTORY)} /></Disclosure> : null}
          </div>
        </section>
        <div className="odSide" id="status">
          <OrderStatusControl order={order} />
          {tickets ? (
            <section className="panel" aria-labelledby="tickets-heading">
              <div className="panelHeader"><h2 id="tickets-heading">Tickets</h2><Link className="button secondary" href={`/tickets/new?order=${order.id}`} prefetch={false}>New ticket</Link></div>
              <div className="panelBody detailList">
                {tickets.map(ticket => (
                  <div className="detailRow" key={ticket.id}>
                    <strong><Link href={`/tickets/${ticket.id}`} prefetch={false}>#{ticket.ticket_number} · {ticket.issue}</Link></strong>
                    <small>{labelFor(TICKET_STATUSES, ticket.status)}{isClosed(ticket) ? '' : ` · ${nextTicketAction(ticket).label}`}</small>
                  </div>
                ))}
                {tickets.length ? null : <p className="muted odFlush">No tickets for this order.</p>}
              </div>
            </section>
          ) : null}
          {detail.notes?.length ? (
            <section className="panel" aria-labelledby="notes-heading">
              <div className="panelHeader"><h2 id="notes-heading">Notes</h2></div>
              <div className="panelBody detailList">
                {detail.notes.map(note => (
                  <div className="detailRow" key={note.id}>
                    <strong>{note.actor_name || 'Operator'}</strong>
                    <small>{formatDateTime(note.created_at)}</small>
                    <p>{note.body || note.note || note.notes}</p>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}

function ShipmentCard({ order, shipment }) {
  const awb = shipment.waybill || shipment.awb_number || '';
  const trackingUrl = shipment.tracking_url || (awb && awb === order.awb_number ? order.tracking_url : '');
  const labelUrl = shipment.label_url || (shipment.id && awb && shipment.courier_code === 'delhivery' && !shipment.label_error ? `/api/crm/shipments/${shipment.id}/label-file` : '');
  const failure = shipmentFailureReason(shipment);
  return (
    <li className="odShipment">
      <div className="odShipmentHead">
        <h3>{shipmentTypeLabel(shipment.shipment_type, shipment.direction, shipment.carrier_response?.replacement_part)}</h3>
        <StatusPill value={shipment.status || 'not_set'} />
        <small className="muted">Updated {formatDateTime(shipment.updated_at || shipment.created_at) || 'not recorded'}</small>
      </div>
      <dl className="odFacts">
        <Fact label="Courier">{[shipment.courier_code || shipment.courier, shipment.service_code || shipment.service_mode].filter(Boolean).join(' · ').replaceAll('_', ' ')}</Fact>
        <Fact label="AWB">{awb ? <span className="odCopyRow">{awb}<CopyButton value={awb} label={`AWB ${awb}`} /></span> : ''}</Fact>
        <Fact label="Tracking">{trackingUrl ? <a href={trackingUrl} target="_blank" rel="noreferrer">Open tracking</a> : ''}</Fact>
        <Fact label="Label">{labelUrl ? <a href={labelUrl} target="_blank" rel="noreferrer">Open label</a> : shipment.label_error}</Fact>
      </dl>
      {failure ? <p className="dangerText">{failure}</p> : null}
      <ShipmentActions orderId={order.id} shipment={shipment} />
    </li>
  );
}

function HistoryList({ items }) {
  return (
    <ol className="timeline odHistory">
      {items.map(item => {
        const change = historyChange(item.old_value, item.new_value);
        return (
          <li className="timelineItem" key={item.id}>
            <strong>{sentence(item.event_type)}</strong>
            <small>{[formatDateTime(item.created_at), item.actor_name || 'System'].filter(Boolean).join(' · ')}</small>
            {change ? <p>{change}</p> : null}
            {item.notes ? <p className="muted">{item.notes}</p> : null}
          </li>
        );
      })}
    </ol>
  );
}

function Block({ title, edit, children }) {
  return (
    <section className="odBlock">
      <div className="odBlockHead"><h3>{title}</h3>{edit}</div>
      {children}
    </section>
  );
}

function Fact({ label, wide = false, children }) {
  return <div className={wide ? 'wide' : undefined}><dt>{label}</dt><dd>{children || <span className="muted">Not set</span>}</dd></div>;
}

function telHref(phone) {
  return `tel:${String(phone).replace(/[^\d+]/g, '')}`;
}

function sentence(value) {
  const text = String(value || 'Update').replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatDateTime(value) {
  if (!value) return '';
  return new Date(value).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata'
  });
}

function deliveryModeDetails(value) {
  const modes = {
    courier: ['Courier delivery', 'Ship the kit to the customer or their chosen garage.'],
    porter: ['Bengaluru quick delivery', 'Send the kit locally using Porter or another same-day service.'],
    hand_off: ['Workshop pickup', 'Customer collects the kit from an HMT workshop.'],
    install_at_hsr: ['HSR workshop handoff', 'Kit stays at HSR for direct installation.'],
    install_at_cv_raman: ['CV Raman Nagar handoff', 'Kit stays at CV Raman Nagar for direct installation.'],
    unknown: ['Handoff not selected', 'Choose how the customer will receive the kit.']
  };
  const [label, description] = modes[value] || modes.unknown;
  return { label, description };
}

function shipmentTypeLabel(type, direction, replacementPart = '') {
  if (type === 'replacement') {
    const part = String(replacementPart || '').replaceAll('_', ' ').trim();
    return part ? `Replacement · ${part.replace(/\b\w/g, character => character.toUpperCase())}` : 'Replacement';
  }
  if (type === 'reverse') return 'Reverse pickup';
  if (type === 'rto') return 'RTO';
  if (direction === 'reverse') return 'Reverse';
  return 'Original';
}
