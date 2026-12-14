import { withTransaction } from './db.js';
import { AppError } from './errors.js';

const INTEGER_UNITS = new Set(['pc', 'packet', 'dozen']);   // cannot be sold fractionally
const MAX_QTY = 1000;

/** Validate a quantity for a given unit; returns a clean number. */
export function validateQuantity(raw, unit) {
  const qty = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  if (typeof qty !== 'number' || !Number.isFinite(qty))
    throw new AppError('INVALID_QUANTITY', 'Quantity must be a number.');
  if (qty <= 0) throw new AppError('INVALID_QUANTITY', 'Quantity must be greater than zero.');
  if (qty > MAX_QTY) throw new AppError('INVALID_QUANTITY', `Quantity cannot exceed ${MAX_QTY}.`);
  if (INTEGER_UNITS.has(unit) && !Number.isInteger(qty))
    throw new AppError('INVALID_QUANTITY', `This product is sold in whole ${unit}s.`);
  return Math.round(qty * 1000) / 1000;
}

function validateProductId(id) {
  const n = typeof id === 'string' && /^\d+$/.test(id) ? Number(id) : id;
  if (!Number.isInteger(n) || n <= 0) throw new AppError('INVALID_PRODUCT_ID', 'productId must be a positive integer.');
  return n;
}

export class CartService {
  constructor(db) { this.db = db; }

  setting(key, fallback) {
    const r = this.db.prepare('SELECT value FROM settings WHERE key=?').get(key);
    return r ? r.value : fallback;
  }

  /** Get the customer's single ACTIVE cart, creating it if needed (idempotent). */
  _activeCart(customerId) {
    if (!this.db.prepare('SELECT 1 FROM customers WHERE id=?').get(customerId))
      throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found.', 404);
    this.db.prepare("INSERT OR IGNORE INTO carts(customer_id,status) VALUES (?, 'ACTIVE')").run(customerId);
    return this.db.prepare("SELECT * FROM carts WHERE customer_id=? AND status='ACTIVE'").get(customerId);
  }

  _product(productId) {
    const p = this.db.prepare(`SELECT p.*, COALESCE(p.gst_rate, c.gst_rate) AS eff_gst
      FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id=?`).get(productId);
    if (!p || !p.is_active) throw new AppError('PRODUCT_NOT_FOUND', 'Product not found.', 404);
    return p;
  }

  /** Cart view. Prices ALWAYS come from SQL; totals are computed from integer paise. */
  _view(cart) {
    const defaultGst = Number(this.setting('default_gst_rate', '5'));
    const rows = this.db.prepare(`
      SELECT ci.product_id, ci.quantity, p.name, p.unit, p.sku, p.price_paise, p.stock_qty,
             COALESCE(p.gst_rate, c.gst_rate, ?) AS gst_rate
      FROM cart_items ci JOIN products p ON p.id=ci.product_id JOIN categories c ON c.id=p.category_id
      WHERE ci.cart_id=? ORDER BY ci.id`).all(defaultGst, cart.id);
    let subtotal = 0, tax = 0;
    const items = rows.map((r) => {
      const lineSubtotal = Math.round(r.quantity * r.price_paise);
      const lineTax = Math.round((lineSubtotal * r.gst_rate) / 100);
      subtotal += lineSubtotal; tax += lineTax;
      return { productId: r.product_id, sku: r.sku, name: r.name, unit: r.unit, quantity: r.quantity,
        unitPricePaise: r.price_paise, gstRate: r.gst_rate, stockQty: r.stock_qty,
        lineSubtotalPaise: lineSubtotal, lineTaxPaise: lineTax, lineTotalPaise: lineSubtotal + lineTax };
    });
    return { cartId: cart.id, customerId: cart.customer_id, items, itemCount: items.length,
      subtotalPaise: subtotal, taxPaise: tax, grandTotalPaise: subtotal + tax };
  }

  getCart(customerId = 1) {
    return withTransaction(this.db, () => this._view(this._activeCart(customerId)));
  }

  /** Add quantity. Existing product -> quantity increases (no duplicate row). */
  addItem(customerId, productId, quantity) {
    const pid = validateProductId(productId);
    return withTransaction(this.db, () => {
      const product = this._product(pid);
      const qty = validateQuantity(quantity, product.unit);
      const cart = this._activeCart(customerId);
      const existing = this.db.prepare('SELECT quantity FROM cart_items WHERE cart_id=? AND product_id=?').get(cart.id, pid);
      const newQty = Math.round(((existing?.quantity ?? 0) + qty) * 1000) / 1000;
      this._assertStock(product, newQty);
      this.db.prepare(`INSERT INTO cart_items(cart_id,product_id,quantity) VALUES (?,?,?)
        ON CONFLICT(cart_id,product_id) DO UPDATE SET quantity=excluded.quantity, updated_at=CURRENT_TIMESTAMP`)
        .run(cart.id, pid, newQty);
      return this._view(cart);
    });
  }

  /** Set an exact quantity for a product that is already in the cart. */
  updateItem(customerId, productId, quantity) {
    const pid = validateProductId(productId);
    return withTransaction(this.db, () => {
      const product = this._product(pid);
      const qty = validateQuantity(quantity, product.unit);
      const cart = this._activeCart(customerId);
      this._assertStock(product, qty);
      const r = this.db.prepare('UPDATE cart_items SET quantity=?, updated_at=CURRENT_TIMESTAMP WHERE cart_id=? AND product_id=?')
        .run(qty, cart.id, pid);
      if (r.changes === 0) throw new AppError('ITEM_NOT_IN_CART', `${product.name} is not in the cart. Add it first.`, 404);
      return this._view(cart);
    });
  }

  removeItem(customerId, productId) {
    const pid = validateProductId(productId);
    return withTransaction(this.db, () => {
      const cart = this._activeCart(customerId);
      const r = this.db.prepare('DELETE FROM cart_items WHERE cart_id=? AND product_id=?').run(cart.id, pid);
      if (r.changes === 0) throw new AppError('ITEM_NOT_IN_CART', 'That product is not in the cart.', 404);
      return this._view(cart);
    });
  }

  clearCart(customerId) {
    return withTransaction(this.db, () => {
      const cart = this._activeCart(customerId);
      this.db.prepare('DELETE FROM cart_items WHERE cart_id=?').run(cart.id);
      return this._view(cart);
    });
  }

  _assertStock(product, qty) {
    if (qty > product.stock_qty)
      throw new AppError('INSUFFICIENT_STOCK',
        `Only ${product.stock_qty} ${product.unit} of ${product.name} available.`, 409);
  }

  /** Atomically: re-verify stock, decrement it, write order + items + invoice, close the cart. */
  checkout(customerId) {
    return withTransaction(this.db, () => {
      const cart = this._activeCart(customerId);
      const view = this._view(cart);
      if (view.items.length === 0) throw new AppError('EMPTY_CART', 'Cart is empty.', 400);

      const dec = this.db.prepare(`UPDATE products SET stock_qty = stock_qty - ?, updated_at=CURRENT_TIMESTAMP
        WHERE id=? AND is_active=1 AND stock_qty >= ?`);
      for (const it of view.items) {
        if (dec.run(it.quantity, it.productId, it.quantity).changes === 0)
          throw new AppError('INSUFFICIENT_STOCK', `Not enough stock for ${it.name}.`, 409); // rolls back everything
      }
      const orderId = Number(this.db.prepare(`INSERT INTO orders(customer_id,cart_id,subtotal_paise,tax_paise,total_paise)
        VALUES (?,?,?,?,?)`).run(customerId, cart.id, view.subtotalPaise, view.taxPaise, view.grandTotalPaise).lastInsertRowid);
      const ins = this.db.prepare(`INSERT INTO order_items(order_id,product_id,product_name,unit,quantity,unit_price_paise,
        gst_rate,line_subtotal_paise,line_tax_paise,line_total_paise) VALUES (?,?,?,?,?,?,?,?,?,?)`);
      for (const it of view.items)
        ins.run(orderId, it.productId, it.name, it.unit, it.quantity, it.unitPricePaise, it.gstRate,
          it.lineSubtotalPaise, it.lineTaxPaise, it.lineTotalPaise);
      const prefix = this.setting('invoice_prefix', 'INV');
      const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const invoiceNumber = `${prefix}-${ymd}-${String(orderId).padStart(6, '0')}`;
      this.db.prepare(`INSERT INTO invoices(invoice_number,order_id,subtotal_paise,tax_paise,total_paise) VALUES (?,?,?,?,?)`)
        .run(invoiceNumber, orderId, view.subtotalPaise, view.taxPaise, view.grandTotalPaise);
      this.db.prepare("UPDATE carts SET status='CHECKED_OUT', updated_at=CURRENT_TIMESTAMP WHERE id=?").run(cart.id);
      return { orderId, invoiceNumber, ...view };
    });
  }
}
