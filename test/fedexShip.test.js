import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFedexShipmentPayload, cancelFedexShipment, mapWixOrderToFedexShipment, parseFedexShipmentResponse } from '../src/fedexShip.js';

test('builds FedEx Ship API payload for international shipment', () => {
  const payload = buildFedexShipmentPayload(
    {
      raw_order: {
        id: 'wix-order-id',
        number: '10446',
        currency: 'INR',
        buyerInfo: { email: 'buyer@example.com' },
        priceSummary: { total: { amount: '18498' } },
        shippingInfo: {
          logistics: {
            shippingDestination: {
              address: {
                addressLine: 'Main Street 1',
                city: 'Berlin',
                subdivision: 'DE-BE',
                postalCode: '10115',
                country: 'DE'
              },
              contactDetails: {
                firstName: 'Ada',
                lastName: 'Buyer',
                phone: '4912345678'
              }
            }
          }
        },
        lineItems: [
          {
            productName: { original: 'Hold My Throttle' },
            quantity: 1,
            physicalProperties: { weight: 0.4 }
          }
        ]
      }
    },
    {
      fedex: { accountNumber: '210264166' },
      defaults: { weightGrams: 400, lengthCm: 23, widthCm: 14, heightCm: 6, internationalShipmentType: 'Commercial' }
    },
    { orderNumber: '10446' }
  );

  assert.equal(payload.labelResponseOptions, 'LABEL');
  assert.equal(payload.accountNumber.value, '210264166');
  assert.equal(payload.requestedShipment.serviceType, 'FEDEX_INTERNATIONAL_PRIORITY');
  assert.equal(payload.requestedShipment.shipper.contact.personName, 'Sai Preetham');
  assert.equal(payload.requestedShipment.recipients[0].address.countryCode, 'DE');
  assert.equal(payload.requestedShipment.recipients[0].address.stateOrProvinceCode, 'BE');
  assert.equal(payload.requestedShipment.requestedPackageLineItems[0].weight.units, 'KG');
  assert.equal(payload.requestedShipment.customsClearanceDetail.commercialInvoice.shipmentPurpose, 'SOLD');
  assert.equal(payload.requestedShipment.labelSpecification.imageType, 'PDF');
});

test('parses FedEx Ship API response tracking and label', () => {
  const parsed = parseFedexShipmentResponse({
    output: {
      transactionShipments: [
        {
          masterTrackingNumber: '794612345678',
          pieceResponses: [
            {
              trackingNumber: '794612345678',
              packageDocuments: [
                {
                  contentType: 'PDF',
                  encodedLabel: 'JVBERi0x'
                }
              ]
            }
          ]
        }
      ]
    }
  });

  assert.equal(parsed.waybill, '794612345678');
  assert.equal(parsed.labelBase64, 'JVBERi0x');
  assert.equal(parsed.labelFormat, 'PDF');
});

test('uses the CRM shipping override for the FedEx recipient', () => {
  const payload = mapWixOrderToFedexShipment(
    { lineItems: [] },
    { fedex: { accountNumber: '123' }, defaults: {} },
    {
      deliveryOverride: {
        address: { addressLine: '10 Shipping Street', city: 'Washington', subdivision: 'DC', postalCode: '20001', country: 'US' },
        contact: { firstName: 'Shipping', lastName: 'Recipient', phone: '12025550123' }
      }
    }
  );

  assert.equal(payload.requestedShipment.recipients[0].contact.personName, 'Shipping Recipient');
  assert.equal(payload.requestedShipment.recipients[0].address.streetLines[0], '10 Shipping Street');
  assert.equal(payload.requestedShipment.recipients[0].address.postalCode, '20001');
});

test('FedEx cancellation requires explicit confirmation from FedEx', async () => {
  const config = { fedex: { baseUrl: 'https://fedex.test', clientId: 'id', clientSecret: 'secret', accountNumber: '123456789' } };
  const originalFetch = globalThis.fetch;
  let reply; let request;
  globalThis.fetch = async (url, options) => {
    if (String(url).endsWith('/oauth/token')) return Response.json({ access_token: 'token', expires_in: 3600 });
    request = { url, options };
    return reply;
  };
  try {
    reply = Response.json({ output: { cancelledShipment: true } });
    await cancelFedexShipment(' 3867 92199973 ', config);
    assert.equal(request.url, 'https://fedex.test/ship/v1/shipments/cancel');
    assert.equal(request.options.method, 'PUT');
    const body = JSON.parse(request.options.body);
    assert.equal(body.trackingNumber, '386792199973');
    assert.equal(body.accountNumber.value, '123456789');
    assert.equal(body.deletionControl, 'DELETE_ALL_PACKAGES');
    reply = Response.json({ output: { cancelledShipment: false, alerts: [{ message: 'Already tendered' }] } });
    await assert.rejects(cancelFedexShipment('1', config), /Already tendered/);
    reply = Response.json({ errors: [{ message: 'Account mismatch' }] }, { status: 400 });
    await assert.rejects(cancelFedexShipment('1', config), /\(400\): Account mismatch/);
    reply = Response.json({});
    await assert.rejects(cancelFedexShipment('1', config), /did not confirm/);
    await assert.rejects(cancelFedexShipment('1', { fedex: {} }), /FedEx cancellation requires/);
  } finally { globalThis.fetch = originalFetch; }
});
