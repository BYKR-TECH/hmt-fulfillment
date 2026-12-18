import test from 'node:test';
import assert from 'node:assert/strict';
import { priceOrder } from '../lib/dropship/pricing.js';
const dealer = { active: true, price_16k_paise: 1460000, price_19k_paise: 1720000 };
const catalogue = [{ product_id: 452, name: 'Kit A', enabled: true, category: '16k' }, { product_id: 410, variation_id: 12, name: 'Kit B', enabled: true, category: '19k' }];
test('fixed inclusive prices ignore client amounts and have no quantity discounts', () => {
 const result = priceOrder(dealer, [{ product_id: 452, quantity: 3, unit_price_paise: 1 }, { product_id: 410, variation_id: 12, quantity: 2 }], catalogue);
 assert.equal(result.total_paise, 7820000);
 assert.equal(result.subtotal_paise + result.tax_paise, result.total_paise);
 assert.equal(result.items[0].unit_price_paise, 1460000);
 dealer.price_16k_paise = 1500000;
 assert.equal(result.items[0].unit_price_paise, 1460000);
 dealer.price_16k_paise = 1460000;
});
test('rejects invalid variants, quantities, disabled dealers and duplicate rows', () => {
 for (const quantity of [0, -1, 1.5, Infinity, 1001]) assert.throws(() => priceOrder(dealer, [{ product_id: 452, quantity }], catalogue));
 assert.throws(() => priceOrder(dealer, [{ product_id: 410, quantity: 1 }], catalogue));
 assert.throws(() => priceOrder({ ...dealer, active: false }, [{ product_id: 452, quantity: 1 }], catalogue));
 assert.throws(() => priceOrder(dealer, [{ product_id: 452, quantity: 1 }, { product_id: 452, quantity: 1 }], catalogue));
});
