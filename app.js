import express from 'express';
import cors from 'cors';
import { CartService } from './cartService.js';
import { AppError } from './errors.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Build the Express app around an open DB handle (kept separate so it is testable). */
export function createApp(db, { corsOrigin = process.env.CORS_ORIGIN } = {}) {
  const app = express();
  const cart = new CartService(db);
  app.use(cors({ origin: corsOrigin ? corsOrigin.split(',') : false }));
  app.use(express.json({ limit: '100kb' }));
  // Until real auth exists the customer comes from a header; defaults to the walk-in customer.
  const cid = (req) => Number(req.get('x-customer-id') || 1);
  const wrap = (fn) => (req, res, next) => { try { res.json(fn(req)); } catch (e) { next(e); } };

  app.get('/health', (_req, res) => { db.prepare('SELECT 1').get(); res.json({ status: 'ok' }); });
  app.get('/api/cart', wrap((req) => cart.getCart(cid(req))));
  app.post('/api/cart/add', wrap((req) => cart.addItem(cid(req), req.body?.productId, req.body?.quantity)));
  app.put('/api/cart/update', wrap((req) => cart.updateItem(cid(req), req.body?.productId, req.body?.quantity)));
  app.delete('/api/cart/remove/:productId', wrap((req) => cart.removeItem(cid(req), req.params.productId)));
  app.delete('/api/cart/clear', wrap((req) => cart.clearCart(cid(req))));
  app.post('/api/cart/checkout', wrap((req) => cart.checkout(cid(req))));


  const distPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
  app.use(express.static(distPath));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/') && req.path !== '/health') {
      return res.sendFile(path.join(distPath, 'index.html'));
    }
    next();
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Invalid JSON body.' } });
    console.error(err);
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Unexpected server error.' } });
  });
  return app;
}
