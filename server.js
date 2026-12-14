import { openDb } from './db.js';
import { seedCatalog } from './seed.js';
import { createApp } from './app.js';

const db = openDb(process.env.DATABASE_FILE || './voxcheckout.db');
if (db.prepare('SELECT COUNT(*) n FROM products').get().n === 0) seedCatalog(db);
const port = Number(process.env.PORT || 4000);
createApp(db).listen(port, () => console.log(`VoxCheckout API listening on :${port}`));
