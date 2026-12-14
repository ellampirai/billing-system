import { openDb } from './db.js';
import { fileURLToPath } from 'node:url';

const CATEGORIES = [['Fruits', 0], ['Vegetables', 0], ['Dairy', 5], ['Groceries', 5], ['Bakery', 5], ['Beverages', 12], ['Snacks', 12]];
// [sku, name, aliases, category, unit, price in rupees, stock]
const PRODUCTS = [
  ['FR001', 'Apple', ['apples', 'seb'], 'Fruits', 'kg', 180, 50],
  ['FR002', 'Banana', ['bananas', 'kela'], 'Fruits', 'dozen', 60, 40],
  ['FR003', 'Orange', ['oranges', 'santra'], 'Fruits', 'kg', 90, 40],
  ['FR004', 'Mango', ['mangoes', 'aam'], 'Fruits', 'kg', 150, 30],
  ['FR005', 'Grapes', ['grape'], 'Fruits', 'kg', 120, 25],
  ['VG001', 'Tomato', ['tomatoes', 'tamatar'], 'Vegetables', 'kg', 40, 60],
  ['VG002', 'Onion', ['onions', 'pyaz'], 'Vegetables', 'kg', 35, 80],
  ['VG003', 'Potato', ['potatoes', 'aloo'], 'Vegetables', 'kg', 30, 90],
  ['VG004', 'Carrot', ['carrots', 'gajar'], 'Vegetables', 'kg', 50, 40],
  ['VG005', 'Green Chilli', ['chilli', 'chillies'], 'Vegetables', 'kg', 80, 15],
  ['DA001', 'Milk Packet', ['milk', 'milk packets'], 'Dairy', 'packet', 28, 100],
  ['DA002', 'Curd', ['yogurt', 'dahi'], 'Dairy', 'packet', 35, 60],
  ['DA003', 'Butter', [], 'Dairy', 'packet', 56, 40],
  ['DA004', 'Paneer', [], 'Dairy', 'packet', 90, 30],
  ['DA005', 'Cheese Slices', ['cheese'], 'Dairy', 'packet', 140, 25],
  ['GR001', 'Basmati Rice', ['rice'], 'Groceries', 'kg', 110, 100],
  ['GR002', 'Wheat Flour', ['atta', 'flour'], 'Groceries', 'kg', 45, 100],
  ['GR003', 'Sugar', [], 'Groceries', 'kg', 44, 80],
  ['GR004', 'Toor Dal', ['dal'], 'Groceries', 'kg', 130, 60],
  ['GR005', 'Sunflower Oil', ['oil', 'cooking oil'], 'Groceries', 'litre', 150, 50],
  ['BK001', 'Bread', ['bread loaf'], 'Bakery', 'pc', 40, 50],
  ['BK002', 'Eggs', ['egg'], 'Bakery', 'dozen', 84, 40],
  ['BV001', 'Orange Juice', ['juice'], 'Beverages', 'litre', 110, 30],
  ['BV002', 'Tea Powder', ['tea'], 'Beverages', 'packet', 120, 40],
  ['SN001', 'Potato Chips', ['chips'], 'Snacks', 'packet', 20, 120],
];
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

export function seedCatalog(db) {
  const setting = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES (?,?)');
  setting.run('default_gst_rate', '5');           // used when neither product nor category sets a rate
  setting.run('invoice_prefix', 'INV');
  setting.run('store_name', 'VoxCheckout Store');
  db.prepare("INSERT OR IGNORE INTO customers(id,name) VALUES (1,'Walk-in Customer')").run();
  const cat = db.prepare('INSERT OR IGNORE INTO categories(name,gst_rate) VALUES (?,?)');
  CATEGORIES.forEach(([n, r]) => cat.run(n, r));
  const prod = db.prepare(`INSERT OR IGNORE INTO products
    (sku,name,name_normalized,aliases,category_id,unit,price_paise,stock_qty)
    VALUES (?,?,?,?,(SELECT id FROM categories WHERE name=?),?,?,?)`);
  for (const [sku, name, aliases, c, unit, price, stock] of PRODUCTS)
    prod.run(sku, name, norm(name), JSON.stringify(aliases), c, unit, Math.round(price * 100), stock);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = openDb(process.env.DATABASE_FILE || './voxcheckout.db');
  seedCatalog(db);
  console.log('Seeded', db.prepare('SELECT COUNT(*) n FROM products').get().n, 'products');
}
