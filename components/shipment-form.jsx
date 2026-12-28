'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BOOKING_COURIERS, COURIERS } from '@/lib/crm/constants';

export function ShipmentForm({ order, shipments = [], packageDefaults = {}, pickupLocation = '' }) {
  const router = useRouter();
  const needsReplacement = order.internal_status === 'replacement_required';
  const [message, setMessageText] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [labelBusy, setLabelBusy] = useState(false);
  const [rateBusy, setRateBusy] = useState(false);
  const [fedexRate, setFedexRate] = useState(null);
  const [shiprocketQuotes, setShiprocketQuotes] = useState([]);
  const [shiprocketCourierId, setShiprocketCourierId] = useState('');
  const [courier, setCourier] = useState(order.courier || defaultCourierForOrder(order));
  const [shipmentType, setShipmentType] = useState('original');
  const [replacementPart, setReplacementPart] = useState('');
  const [selectedPickupLocation, setSelectedPickupLocation] = useState(pickupLocation || 'Sis Vars');
  const [labelUrl, setLabelUrl] = useState(order.label_url || '');
  const [awbNumber, setAwbNumber] = useState(order.awb_number || '');
  const [trackingUrl, setTrackingUrl] = useState(order.tracking_url || '');
  const [deliveryDetails, setDeliveryDetails] = useState({
    phone: order.phone || '',
    pincode: order.pincode || '',
    addressLine1: order.address_line1 || ''
  });
  const [needsDeliveryFix, setNeedsDeliveryFix] = useState(false);
  const selectedBookingCourier = BOOKING_COURIERS.find(item => item.code === courier);
  const services = selectedBookingCourier?.services || [];
  const canGenerateLabel = Boolean(labelUrl || awbNumber);
  const hasExistingShipment = Boolean(shipments.length || order.awb_number || order.shipment_status === 'shipment_booked');
  const manualOnly = !selectedBookingCourier?.enabled;
  const bookDisabled = busy || (courier === 'shiprocket' && !shiprocketCourierId);
  const isReturn = ['reverse', 'rto'].includes(shipmentType);

  function setMessage(text) {
    setFailed(false);
    setMessageText(text);
  }

  function setError(text) {
    setFailed(true);
    setMessageText(text);
  }

  // A closed section cannot show the browser's validation message.
  function revealInvalidField(event) {
    const section = event.target.closest('details');
    if (section) section.open = true;
  }

  async function submit(event) {
    event.preventDefault();
    setMessage('');
    setNeedsDeliveryFix(false);
    const submitter = event.nativeEvent.submitter;
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(form.entries());
    if (submitter?.name) body[submitter.name] = submitter.value;
    if (body.booking_action === 'book_courier' && hasExistingShipment && shipmentType === 'original') {
      const confirmed = window.confirm(
        `This order already has a shipment${order.awb_number ? ` (${order.awb_number})` : ''}. Book a new outbound shipment with a new reference?`
      );
      if (!confirmed) return;
      body.allow_multiple_shipments = 'true';
    }
    if (shipmentType !== 'original') body.allow_multiple_shipments = 'true';
    if (['reverse', 'rto'].includes(shipmentType)) body.service_code = courier === 'shiprocket' ? 'shiprocket_return' : 'reverse_pickup';
    setBusy(true);
    try {
      const response = await fetch(`/api/crm/orders/${order.id}/shipment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = (data.validation || [data.error || 'Shipment booking failed']).join(', ');
        setError(error);
        setNeedsDeliveryFix(/pincode|phone|address/i.test(error));
        return;
      }
      if (data.label_url) setLabelUrl(data.label_url);
      if (data.awb_number) setAwbNumber(data.awb_number);
      if (data.tracking_url) setTrackingUrl(data.tracking_url);
      setMessage(data.demo ? 'Validated in demo mode. Configure courier credentials and Supabase to persist.' : data.message || 'Shipment saved.');
      router.refresh();
    } catch {
      setError('No response received. Refresh the page and check for a new shipment before booking again.');
    } finally {
      setBusy(false);
    }
  }

  async function openOrGenerateLabel(event) {
    event?.preventDefault();
    setMessage('');
    if (labelUrl) {
      window.open(labelUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    if (!awbNumber) {
      setError('AWB is required before generating a shipping label.');
      return;
    }
    // Open synchronously so browsers do not block the label as a popup. The tab
    // is navigated only after the carrier confirms a usable label URL.
    const labelWindow = window.open('', '_blank');
    if (labelWindow) labelWindow.opener = null;
    setLabelBusy(true);
    try {
      const response = await fetch(`/api/crm/orders/${order.id}/label`, { method: 'POST' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        labelWindow?.close();
        setError(data.error || 'Label generation failed.');
        return;
      }
      if (data.label_url) {
        setLabelUrl(data.label_url);
        if (labelWindow) labelWindow.location.replace(data.label_url);
        else window.open(data.label_url, '_blank', 'noopener,noreferrer');
        setMessage('Label opened in a new tab.');
      } else {
        labelWindow?.close();
        setError('No label URL was returned by the courier.');
      }
    } catch {
      labelWindow?.close();
      setError('Label generation could not be completed. Please try again.');
    } finally {
      setLabelBusy(false);
    }
  }

  function downloadFedexTemplate(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget.form);
    const params = new URLSearchParams();
    for (const key of ['weight_grams', 'length_cm', 'width_cm', 'height_cm', 'product_value']) {
      const value = form.get(key);
      if (value) params.set(key, value);
    }
    params.set('_', String(Date.now()));
    window.location.href = `/api/crm/orders/${order.id}/fedex-template?${params.toString()}`;
  }

  async function getFedexEstimate(event) {
    event.preventDefault();
    setMessage('');
    setFedexRate(null);
    const form = new FormData(event.currentTarget.form);
    const body = Object.fromEntries(['weight_grams', 'length_cm', 'width_cm', 'height_cm', 'product_value'].map(key => [key, form.get(key)]));
    setRateBusy(true);
    try {
      const response = await fetch(`/api/crm/orders/${order.id}/fedex-rate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || 'FedEx estimate failed.');
      const quote = data.quotes?.[0] || null;
      setFedexRate(quote);
      setMessage(quote ? 'FedEx estimate loaded.' : 'FedEx returned no rate quotes for this shipment.');
    } catch (error) { setError(error.message); } finally { setRateBusy(false); }
  }

  async function getShiprocketEstimates(event) {
    const body = Object.fromEntries(new FormData(event.currentTarget.form).entries());
    setMessage(''); setShiprocketQuotes([]); setShiprocketCourierId(''); setRateBusy(true);
    try {
      const response = await fetch(`/api/crm/orders/${order.id}/shipping-estimate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, courier: 'shiprocket' }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Estimates failed');
      setShiprocketQuotes(data.quotes || []);
      setMessage(data.quotes?.length ? `${data.quotes.length} courier services available. Select one to book.` : 'No couriers available for this route.');
    } catch (error) { setError(error.message); } finally { setRateBusy(false); }
  }

  return (
    <form className="formGrid shipmentBookingForm" action={`/api/crm/orders/${order.id}/shipment`} method="post" onSubmit={submit} onInvalidCapture={revealInvalidField}>
      {/* Enter activates a form's first submit button. Keep that as "Book", since
          "Save manual AWB" now comes before the visible Book button. */}
      <button type="submit" name="booking_action" value="book_courier" disabled={bookDisabled} aria-hidden="true" tabIndex={-1} style={{ display: 'none' }} />
      <input type="hidden" name="shiprocket_courier_id" value={shiprocketCourierId} />
      {needsDeliveryFix ? (
        <div className="shipmentSource full" role="alert">
          <div>
            <strong>Fix the delivery details, then retry booking</strong>
            <p className="muted">The courier rejected one or more delivery fields. Your entered values stay in this form for the retry.</p>
          </div>
        </div>
      ) : null}
      {needsDeliveryFix ? (
        <>
          <label>
            <span>Recipient phone</span>
            <input name="phone" value={deliveryDetails.phone} onChange={event => setDeliveryDetails(details => ({ ...details, phone: event.target.value }))} required />
          </label>
          <label>
            <span>Delivery pincode</span>
            <input name="pincode" value={deliveryDetails.pincode} onChange={event => setDeliveryDetails(details => ({ ...details, pincode: event.target.value }))} inputMode="numeric" required />
          </label>
          <label className="full">
            <span>Delivery address</span>
            <input name="address_line1" value={deliveryDetails.addressLine1} onChange={event => setDeliveryDetails(details => ({ ...details, addressLine1: event.target.value }))} required />
          </label>
        </>
      ) : (
        <>
          <input type="hidden" name="phone" value={deliveryDetails.phone} />
          <input type="hidden" name="pincode" value={deliveryDetails.pincode} />
          <input type="hidden" name="address_line1" value={deliveryDetails.addressLine1} />
        </>
      )}
      <input type="hidden" name="country" value={order.country || 'IN'} />
      {needsReplacement && shipmentType === 'original' ? (
        <p className="odHint full">This order needs a replacement. Set <strong>Shipment purpose</strong> to <strong>Replacement outbound</strong> before booking.</p>
      ) : null}
      <label>
        <span>Shipment purpose</span>
        <select name="shipment_type" value={shipmentType} onChange={event => setShipmentType(event.target.value)}>
          <option value="original">Original order</option>
          <option value="replacement">Replacement outbound</option>
          <option value="reverse">Reverse pickup</option>
          <option value="rto">RTO movement</option>
        </select>
      </label>
      {shipmentType === 'replacement' ? (
        <label>
          <span>Replacement part</span>
          <select name="replacement_part" value={replacementPart} onChange={event => setReplacementPart(event.target.value)} required>
            <option value="" disabled>Select part</option>
            <option value="full_kit">Full kit</option>
            <option value="switch">Switch</option>
            <option value="control_module">Control module</option>
            <option value="harness">Harness</option>
          </select>
        </label>
      ) : null}
      <label>
        <span>Courier</span>
        <select name="courier" value={courier} onChange={event => { setCourier(event.target.value); setShiprocketQuotes([]); setShiprocketCourierId(''); }}>
          {Array.from(new Set([order.courier, ...COURIERS].filter(Boolean))).map(courier => (
            <option value={courier} key={courier}>{courier.replaceAll('_', ' ')}</option>
          ))}
        </select>
      </label>
      <label>
        <span>Service</span>
        <select name="service_code" value={isReturn ? 'reverse_pickup' : undefined} defaultValue={services[0]?.code || 'manual'} disabled={!services.length || isReturn}>
          {services.length ? services.map(service => (
            <option value={service.code} key={service.code}>{service.name}</option>
          )) : <option value="manual">Manual / not configured</option>}
        </select>
      </label>
      <label>
        <span>Package weight (grams)</span>
        <input name="weight_grams" type="number" min="1" step="1" defaultValue={packageDefaults.weightGrams || 400} />
      </label>
      <label>
        <span>Pickup location</span>
        <select name="pickup_location" value={selectedPickupLocation} onChange={event => setSelectedPickupLocation(event.target.value)}>
          {!['Sis Vars', 'HSR GDP', 'Hold My Throttle HQ', 'Sai Preetham'].includes(selectedPickupLocation) ? <option value={selectedPickupLocation}>{selectedPickupLocation}</option> : null}
          <option value="Sis Vars">Sis Vars</option>
          <option value="HSR GDP">HSR GDP</option>
          <option value="Hold My Throttle HQ">Hold My Throttle HQ</option>
          <option value="Sai Preetham">Sai Preetham</option>
        </select>
      </label>
      <details className="odDisclosure full">
        <summary>More options: size, value, payment and insurance</summary>
        <div className="odDisclosureBody formGrid">
          <label>
            <span>Length (cm)</span>
            <input name="length_cm" type="number" min="0.1" step="0.1" defaultValue={packageDefaults.lengthCm || 23} />
          </label>
          <label>
            <span>Width (cm)</span>
            <input name="width_cm" type="number" min="0.1" step="0.1" defaultValue={packageDefaults.widthCm || 14} />
          </label>
          <label>
            <span>Height (cm)</span>
            <input name="height_cm" type="number" min="0.1" step="0.1" defaultValue={packageDefaults.heightCm || 6} />
          </label>
          <label>
            <span>Product value ({order.currency || 'INR'})</span>
            <input name="product_value" type="number" step="0.01" defaultValue={order.order_value || ''} />
          </label>
          <label>
            <span>Payment mode</span>
            <select name="payment_mode" defaultValue="Prepaid">
              <option>Prepaid</option>
              <option>COD</option>
            </select>
          </label>
          {courier !== 'shiprocket' ? <label className="checkItem full">
            <input type="checkbox" name="insurance" />
            <span>Insurance option requested</span>
          </label> : <p className="muted full">Secure opt-in is off. Turn off Auto Secure in Shiprocket account settings too to prevent automatic cover.</p>}
        </div>
      </details>
      <details className="odDisclosure full" open={manualOnly}>
        <summary>Already booked elsewhere? Add the AWB</summary>
        <div className="odDisclosureBody formGrid">
          {manualOnly ? <p className="muted full">{selectedBookingCourier?.name || courier.replaceAll('_', ' ')} isn’t set up for direct booking. Book with the courier, then save the AWB and tracking link here.</p> : null}
          {order.awb_number && awbNumber === order.awb_number ? <p className="muted full">This is the AWB already on the order. Replace it to add a different shipment.</p> : null}
          <label>
            <span>AWB number</span>
            <input name="awb_number" value={awbNumber} onChange={event => setAwbNumber(event.target.value)} placeholder="From the courier" />
          </label>
          <label>
            <span>Direct tracking link{['delhivery', 'fedex', 'shiprocket'].includes(courier) ? ' (optional)' : ''}</span>
            <input name="tracking_url" type="url" value={trackingUrl} onChange={event => setTrackingUrl(event.target.value)} placeholder="https://carrier.example/track/..." required={!['delhivery', 'fedex', 'shiprocket'].includes(courier)} />
          </label>
          <label>
            <span>Label URL</span>
            <input name="label_url" value={labelUrl} onChange={event => setLabelUrl(event.target.value)} placeholder="Supabase Storage or courier label URL" />
          </label>
          <div className="toolbar full">
            <button type="submit" name="booking_action" value="save_manual_awb" className={manualOnly ? '' : 'secondary'} disabled={busy}>Save manual AWB</button>
          </div>
        </div>
      </details>
      {courier === 'shiprocket' && shiprocketQuotes.length > 0 ? <fieldset className="full shiprocketQuotes"><legend>Choose a courier</legend>
        {shiprocketQuotes.map(quote => <label className="shiprocketQuote" key={quote.courierId}>
          <input type="radio" name="shiprocket_quote" checked={shiprocketCourierId === String(quote.courierId)} onChange={() => setShiprocketCourierId(String(quote.courierId))} />
          <span><strong>{quote.courierName}</strong><small>{quote.estimatedDeliveryDate || quote.estimatedDeliveryDays} · {quote.mode}</small></span>
          <strong>{quote.currency} {quote.rate?.toFixed(2)}</strong>
        </label>)}
        <p className="muted">Booking requests pickup automatically. The confirmation will show whether pickup succeeded.</p>
      </fieldset> : null}
      {courier === 'fedex' && fedexRate ? (
        <div className="shipmentSource full">
          <div>
            <strong>{fedexRate.currency && fedexRate.amount !== '' ? `${fedexRate.currency} ${fedexRate.amount}` : 'FedEx rate returned'}</strong>
            <p className="muted">
              {[fedexRate.serviceName, fedexRate.rateType, fedexRate.transitTime, fedexRate.commitmentDate].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
      ) : null}
      <div className="toolbar full">
        {courier === 'fedex' ? (
          <>
            <button type="button" className="secondary" onClick={getFedexEstimate} disabled={rateBusy}>
              {rateBusy ? 'Checking FedEx…' : 'Get FedEx estimate'}
            </button>
            <button type="button" className="secondary" onClick={downloadFedexTemplate}>
              Generate FedEx Excel
            </button>
          </>
        ) : null}
        {courier === 'shiprocket' ? <button type="button" className={shiprocketCourierId ? 'secondary' : ''} onClick={getShiprocketEstimates} disabled={rateBusy}>{rateBusy ? 'Loading couriers…' : 'Get Shiprocket estimates'}</button> : null}
        <button type="submit" name="booking_action" value="book_courier" className={manualOnly ? 'secondary' : ''} disabled={bookDisabled} aria-busy={busy}>
          {busy ? <><span className="buttonSpinner" aria-hidden="true" />Booking shipment…</> : `Book ${BOOK_LABELS[shipmentType]}`}
        </button>
        {canGenerateLabel ? (
          <button type="button" className="secondary" onClick={openOrGenerateLabel} disabled={labelBusy}>
            {labelBusy ? 'Generating…' : labelUrl ? 'Open label' : 'Generate label'}
          </button>
        ) : null}
      </div>
      {courier === 'shiprocket' && !shiprocketCourierId ? <p className="muted full">Get estimates and choose a courier to book with Shiprocket.</p> : null}
      <p role="status" className={`full bookingMessage ${failed ? 'dangerText' : ''}`}>{message}</p>
    </form>
  );
}

const BOOK_LABELS = { original: 'shipment', replacement: 'replacement', reverse: 'reverse pickup', rto: 'RTO shipment' };

function defaultCourierForOrder(order = {}) {
  const country = String(order.shipping_country || order.country || 'IN').trim().toUpperCase();
  return country && country !== 'IN' && country !== 'INDIA' ? 'fedex' : 'delhivery';
}
