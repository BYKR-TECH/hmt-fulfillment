// Wix keeps payments, refunds and tracking outside the order itself. They are saved
// under payment_refs.raw_payment.wix_archive so old orders can be looked up without Wix.
export const WIX_ARCHIVE_KEY = 'wix_archive';

const text = value => String(value ?? '').trim();
const amount = value => (value?.amount === undefined || value?.amount === null || value.amount === '' ? null : Number(value.amount));
const words = value => text(value).replaceAll('_', ' ').toLowerCase().replace(/^./, letter => letter.toUpperCase());

export function buildWixArchive({ payments = [], refunds = [], fulfillments = [] } = {}, archivedAt = new Date().toISOString()) {
  return { archived_at: archivedAt, payments, refunds, fulfillments };
}

/** Read-only view of everything Wix recorded for one order. `row` is an orders row with payment_refs. */
export function wixOrderRecord(row = {}) {
  const raw = row.raw_order || {};
  const paymentRef = Array.isArray(row.payment_refs) ? row.payment_refs[0] : row.payment_refs;
  const archive = paymentRef?.raw_payment?.[WIX_ARCHIVE_KEY] || null;
  const itemNames = new Map((raw.lineItems || []).map(item => [item.id, text(item.productName?.original)]));
  return {
    archivedAt: archive?.archived_at || '',
    items: (raw.lineItems || []).map((item, index) => ({
      id: item.id || String(index),
      name: text(item.productName?.original) || 'Product',
      options: itemOptions(item),
      sku: text(item.physicalProperties?.sku),
      quantity: Number(item.quantity || 1),
      refundedQuantity: Number(item.refundQuantity || 0),
      unitPrice: amount(item.price),
      total: amount(item.totalPriceAfterTax)
    })),
    coupons: (raw.appliedDiscounts || []).map(discount => ({
      name: text(discount.coupon?.code || discount.coupon?.name || discount.merchantDiscount?.description) || 'Discount',
      amount: amount(discount.coupon?.amount || discount.merchantDiscount?.amount)
    })),
    fees: (raw.additionalFees || []).map(fee => ({ name: text(fee.name) || 'Fee', amount: amount(fee.priceAfterTax || fee.price) })),
    buyerNote: text(raw.buyerNote),
    customFields: (raw.customFields || []).map(field => ({
      label: text(field.title) || 'Custom field',
      value: text(field.value?.stringValue ?? (typeof field.value === 'object' ? JSON.stringify(field.value) : field.value))
    })).filter(field => field.value),
    deliveryInstructions: text(raw.shippingInfo?.logistics?.instructions),
    payments: (archive?.payments || []).map((payment, index) => {
      const details = payment.regularPaymentDetails || {};
      return {
        id: payment.id || String(index),
        amount: amount(payment.amount),
        status: text(details.status || payment.status),
        provider: text(details.paymentProvider),
        method: text(details.paymentMethodName?.buyerLanguageName || details.paymentMethod),
        offline: details.offlinePayment === true,
        providerTransactionId: text(details.providerTransactionId),
        gatewayTransactionId: text(details.gatewayTransactionId),
        createdAt: payment.createdDate || ''
      };
    }),
    refunds: (archive?.refunds || []).map((refund, index) => ({
      id: refund.id || String(index),
      amount: amount(refund.summary?.refunded) ?? sum(refund.transactions),
      statuses: [...new Set((refund.transactions || []).map(item => words(item.refundStatus)).filter(Boolean))],
      manual: (refund.transactions || []).some(item => item.externalRefund),
      reason: text(refund.details?.reason),
      items: (refund.details?.lineItems || refund.details?.items || []).map(item => itemNames.get(item.lineItemId)).filter(Boolean),
      createdAt: refund.createdDate || ''
    })),
    fulfillments: (archive?.fulfillments || []).map((fulfillment, index) => ({
      id: fulfillment.id || String(index),
      courier: text(fulfillment.trackingInfo?.shippingProvider),
      trackingNumber: text(fulfillment.trackingInfo?.trackingNumber),
      trackingUrl: safeUrl(fulfillment.trackingInfo?.trackingLink),
      items: (fulfillment.lineItems || []).map(item => itemNames.get(item.id)).filter(Boolean),
      createdAt: fulfillment.createdDate || ''
    })),
    activity: (raw.activities || []).map((item, index) => ({
      id: item.id || String(index),
      label: item.merchantComment?.message ? 'Staff comment' : words(item.type || item.activityType || 'update'),
      comment: text(item.merchantComment?.message || item.draftOrderChangesApplied?.reason),
      author: text(item.authorEmail),
      createdAt: item.createdDate || ''
    })).sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0))
  };
}

function itemOptions(item) {
  const lines = (item.descriptionLines || []).map(line => {
    const value = text(line.plainText?.original || line.plainTextValue?.original || line.colorInfo?.original || line.color);
    return value ? [text(line.name?.original), value].filter(Boolean).join(': ') : '';
  }).filter(Boolean);
  if (lines.length) return lines;
  return Object.entries(item.catalogReference?.options?.options || {}).map(([name, value]) => `${name}: ${value}`);
}

function sum(transactions = []) {
  const values = transactions.map(item => amount(item.amount)).filter(value => value !== null);
  return values.length ? values.reduce((total, value) => total + value, 0) : null;
}

function safeUrl(value) {
  return /^https?:\/\//i.test(text(value)) ? text(value) : '';
}
