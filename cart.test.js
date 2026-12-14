import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { seedCatalog } from '../src/seed.js';
import { CartService } from '../src/cartService.js';

let db, svc;
const pid = (sku) => db.prepare('SELECT id FROM products WHERE sku=?').get(sku).id;
const rows = () => db.prepare('SELECT COUNT(*) n FROM cart_items').get().n;
const rejects = (fn, code) => assert.throws(fn, (e) => e.code === code);

beforeEach(() => { db = openDb(':memory:'); seedCatalog(db); svc = new CartService(db); });

test('add new product inserts one row with price from SQL', () => {
  const c = svc.addItem(1, pid('FR001'), 2);               // Apple 2 kg @ Rs180, 0% GST
  assert.equal(c.items.length, 1);
  assert.equal(c.items[0].lineSubtotalPaise, 36000);
  assert.equal(c.grandTotalPaise, 36000);
});

test('adding same product again increases quantity, never duplicates', () => {
  svc.addItem(1, pid('FR001'), 2);
  const c = svc.addItem(1, pid('FR001'), 1.5);
  assert.equal(rows(), 1);
  assert.equal(c.items[0].quantity, 3.5);
});

test('string ids/quantities from JSON bodies are accepted and normalised', () => {
  const c = svc.addItem(1, String(pid('FR001')), '2');
  assert.equal(c.items[0].quantity, 2);
});

test('update sets exact quantity; totals recalculated', () => {
  svc.addItem(1, pid('FR001'), 2);
  const c = svc.updateItem(1, pid('FR001'), 5);
  assert.equal(c.items[0].quantity, 5);
  assert.equal(c.grandTotalPaise, 90000);
});

test('update of product not in cart gives clear error', () => {
  rejects(() => svc.updateItem(1, pid('FR001'), 5), 'ITEM_NOT_IN_CART');
});

test('remove and clear work; removing absent item errors', () => {
  svc.addItem(1, pid('FR001'), 1); svc.addItem(1, pid('VG001'), 1);
  assert.equal(svc.removeItem(1, pid('FR001')).items.length, 1);
  rejects(() => svc.removeItem(1, pid('FR001')), 'ITEM_NOT_IN_CART');
  const c = svc.clearCart(1);
  assert.equal(c.items.length, 0); assert.equal(c.grandTotalPaise, 0);
});

test('quantity validation', () => {
  for (const bad of [0, -1, NaN, 'abc', null, undefined, Infinity, 5000])
    rejects(() => svc.addItem(1, pid('FR001'), bad), 'INVALID_QUANTITY');
  rejects(() => svc.addItem(1, pid('DA001'), 1.5), 'INVALID_QUANTITY');   // packets are whole
  assert.equal(rows(), 0);
});

test('product id validation', () => {
  for (const bad of [0, -3, 'x', 1.5, null]) rejects(() => svc.addItem(1, bad, 1), 'INVALID_PRODUCT_ID');
  rejects(() => svc.addItem(1, 99999, 1), 'PRODUCT_NOT_FOUND');
});

test('stock validated on add, on cumulative add, and on update', () => {
  rejects(() => svc.addItem(1, pid('FR005'), 26), 'INSUFFICIENT_STOCK');    // stock 25
  svc.addItem(1, pid('FR005'), 20);
  rejects(() => svc.addItem(1, pid('FR005'), 6), 'INSUFFICIENT_STOCK');     // 26 total
  rejects(() => svc.updateItem(1, pid('FR005'), 30), 'INSUFFICIENT_STOCK');
  assert.equal(svc.getCart(1).items[0].quantity, 20);                       // unchanged after failures
});

test('GST: category rate applied per line, product override wins, totals consistent', () => {
  svc.addItem(1, pid('DA001'), 3);          // milk 3 x 28 = 8400, 5% -> 420
  svc.addItem(1, pid('SN001'), 2);          // chips 2 x 20 = 4000, 12% -> 480
  let c = svc.getCart(1);
  assert.equal(c.subtotalPaise, 12400); assert.equal(c.taxPaise, 900); assert.equal(c.grandTotalPaise, 13300);
  db.prepare('UPDATE categories SET gst_rate=18 WHERE name=?').run('Snacks');   // configurable
  c = svc.getCart(1);
  assert.equal(c.taxPaise, 420 + 720);
  db.prepare('UPDATE products SET gst_rate=0 WHERE sku=?').run('SN001');
  c = svc.getCart(1);
  assert.equal(c.taxPaise, 420);
  assert.equal(c.items.reduce((a, i) => a + i.lineTotalPaise, 0), c.grandTotalPaise);
});

test('price changes in SQL are reflected; client cannot supply a price', () => {
  svc.addItem(1, pid('FR001'), 1);
  db.prepare('UPDATE products SET price_paise=20000 WHERE sku=?').run('FR001');
  assert.equal(svc.getCart(1).grandTotalPaise, 20000);
  assert.equal(svc.addItem.length, 3);      // signature has no price argument at all
});

test('database enforces uniqueness even if service logic were bypassed', () => {
  const cartId = svc.getCart(1).cartId;
  db.prepare('INSERT INTO cart_items(cart_id,product_id,quantity) VALUES (?,?,1)').run(cartId, pid('FR001'));
  assert.throws(() => db.prepare('INSERT INTO cart_items(cart_id,product_id,quantity) VALUES (?,?,1)').run(cartId, pid('FR001')));
  assert.throws(() => db.prepare("INSERT INTO carts(customer_id,status) VALUES (1,'ACTIVE')").run());
});

test('many rapid sequential adds never lose an update', () => {
  for (let i = 0; i < 50; i++) svc.addItem(1, pid('VG003'), 1);   // potato, stock 90
  assert.equal(svc.getCart(1).items[0].quantity, 50); assert.equal(rows(), 1);
});

test('checkout: order, items, invoice, stock decrement, cart closed', () => {
  svc.addItem(1, pid('FR001'), 2); svc.addItem(1, pid('DA001'), 3);
  const r = svc.checkout(1);
  assert.match(r.invoiceNumber, /^INV-\d{8}-\d{6}$/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM order_items').get().n, 2);
  assert.equal(db.prepare('SELECT stock_qty s FROM products WHERE sku=?').get('FR001').s, 48);
  assert.equal(db.prepare('SELECT total_paise t FROM invoices').get().t, r.grandTotalPaise);
  assert.equal(svc.getCart(1).items.length, 0);                   // fresh cart afterwards
  rejects(() => svc.checkout(1), 'EMPTY_CART');
});

test('checkout is all-or-nothing when stock vanished after items were added', () => {
  svc.addItem(1, pid('FR001'), 2); svc.addItem(1, pid('DA001'), 3);
  db.prepare('UPDATE products SET stock_qty=1 WHERE sku=?').run('DA001');    // someone else bought it
  rejects(() => svc.checkout(1), 'INSUFFICIENT_STOCK');
  assert.equal(db.prepare('SELECT stock_qty s FROM products WHERE sku=?').get('FR001').s, 50); // rolled back
  assert.equal(db.prepare('SELECT COUNT(*) n FROM orders').get().n, 0);
  assert.equal(svc.getCart(1).items.length, 2);                              // cart intact
});

test('unknown customer is rejected', () => rejects(() => svc.getCart(999), 'CUSTOMER_NOT_FOUND'));
