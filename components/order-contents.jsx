import { formatCurrency } from '@/lib/crm/data';

export function OrderContents({ order, items }) {
  const contents = normalizedContents(order, items);

  return (
    <div className="tableWrap">
      <table className="contentsTable">
        <thead>
          <tr>
            <th>Item</th>
            <th>SKU</th>
            <th>HSN</th>
            <th>Qty</th>
            <th>Line value</th>
          </tr>
        </thead>
        <tbody>
          {contents.map(item => (
            <tr key={item.id}>
              <td>
                <strong>{item.name}</strong>
              </td>
              <td>{item.sku || '-'}</td>
              <td>{item.hsn || '-'}</td>
              <td>{item.quantity}</td>
              <td>{item.amount ? formatCurrency(item.amount, order.currency) : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Money breakdown under the item list; tax shows "Not provided" when the store sent none. */
export function OrderTotals({ order }) {
  const rows = [
    ['Subtotal', formatCurrency(order.subtotal_amount, order.currency)],
    Number(order.discount_amount) ? ['Discount', `−${formatCurrency(order.discount_amount, order.currency)}`] : null,
    ['Shipping', formatCurrency(order.shipping_amount, order.currency)],
    ['Tax', order.tax_recorded ? formatCurrency(order.tax_amount, order.currency) : 'Not provided']
  ].filter(Boolean);
  return (
    <dl className="facts orderTotals">
      {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      <div><dt>Total</dt><dd>{formatCurrency(order.order_value, order.currency)}</dd></div>
    </dl>
  );
}

export function normalizedContents(order = {}, items = order.items || []) {
  const sourceItems = Array.isArray(items) ? items.filter(Boolean) : [];
  if (sourceItems.length) {
    return sourceItems.map((item, index) => ({
      id: item.id || `${item.product_name || 'item'}-${index}`,
      name: item.product_name || order.product_variant || order.bike_model || 'Product',
      sku: item.sku || '',
      hsn: item.hsn_code || '',
      quantity: Number(item.quantity || 1),
      amount: Number(item.total_price || item.item_price || 0)
    }));
  }

  return [{
    id: `${order.id || 'order'}-summary-item`,
    name: order.product_variant || order.bike_model || 'Product',
    sku: '',
    hsn: '',
    quantity: Number(order.quantity || 1),
    amount: Number(order.order_value || 0)
  }];
}
