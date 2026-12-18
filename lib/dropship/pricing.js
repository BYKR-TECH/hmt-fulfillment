/** All prices and totals are integer paise; configured prices include GST. */
export function priceOrder(dealer, selections, catalogue) {
  if (!dealer?.active) throw new Error('Dealer account is inactive');
  if (!Array.isArray(selections) || !selections.length || selections.length > 100) throw new Error('Select between 1 and 100 products');
  const seen = new Set();
  const items = selections.map(selection => {
    const productId = Number(selection.product_id);
    const variationId = Number(selection.variation_id || 0);
    const key = `${productId}:${variationId}`;
    if (seen.has(key)) throw new Error('Combine duplicate product quantities');
    seen.add(key);
    const product = catalogue.find(row => row.product_id === productId && (row.variation_id || 0) === variationId && row.enabled);
    if (!product) throw new Error('Product is unavailable');
    const quantity = Number(selection.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) throw new Error('Invalid quantity');
    const unit = product.category === '16k' ? Number(dealer.price_16k_paise) : product.category === '19k' ? Number(dealer.price_19k_paise) : NaN;
    if (!Number.isSafeInteger(unit) || unit <= 0) throw new Error('Product pricing is not configured');
    const total = unit * quantity;
    if (!Number.isSafeInteger(total)) throw new Error('Order amount exceeds supported limit');
    const taxable = Math.round(total * 100 / 118);
    return { product_id: productId, variation_id: variationId, name: product.name, sku: product.sku || '', category: product.category, quantity, unit_price_paise: unit, total_paise: total, subtotal_paise: taxable, tax_paise: total - taxable };
  });
  return { items, subtotal_paise: items.reduce((s, i) => s + i.subtotal_paise, 0), tax_paise: items.reduce((s, i) => s + i.tax_paise, 0), total_paise: items.reduce((s, i) => s + i.total_paise, 0) };
}
