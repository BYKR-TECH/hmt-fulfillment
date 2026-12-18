import assert from 'node:assert/strict';
import test from 'node:test';
import { orderListCustomerDetails } from '../lib/crm/order-display.js';

test('dropship order list shows the shipping recipient and identifies the billing customer', () => {
  assert.deepEqual(
    orderListCustomerDetails({
      customer_name: 'Ride Adventure',
      phone: '+91 7795732365',
      billing_company: 'Ride Adventure',
      shipping_name: 'Apurba Sur',
      shipping_phone: '+91 9831308252'
    }),
    {
      recipientName: 'Apurba Sur',
      billedTo: 'Ride Adventure',
      phone: '+91 9831308252'
    }
  );
});

test('ordinary order list does not repeat the same customer as billing information', () => {
  assert.deepEqual(
    orderListCustomerDetails({
      customer_name: 'Akshay Kumar',
      shipping_name: 'Akshay Kumar',
      shipping_phone: '8867206942'
    }),
    {
      recipientName: 'Akshay Kumar',
      billedTo: '',
      phone: '8867206942'
    }
  );
});
