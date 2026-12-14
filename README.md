# VoxCheckout AI (backend core)

Status: database schema, cart/checkout service, Express API and tests.
NOT yet built: React frontend, Python ML service (Whisper/VAD/NLP/RapidFuzz), PDF invoices, reports.

## Run locally (Node >= 22.13)
    cd backend
    npm install
    cp .env.example .env
    npm run seed      # creates voxcheckout.db with 25 sample products
    npm test          # 16 tests (verified passing; they use only built-in Node modules)
    npm start         # http://localhost:4000/health

## API (header x-customer-id optional, defaults to 1)
    GET    /api/cart
    POST   /api/cart/add        {"productId": 1, "quantity": 2}
    PUT    /api/cart/update     {"productId": 1, "quantity": 5}
    DELETE /api/cart/remove/:productId
    DELETE /api/cart/clear
    POST   /api/cart/checkout
Money values are integer paise. Errors: {"error":{"code","message"}}.

## Deploying the backend (Render)
1. Push this folder to GitHub.
2. Render > New Web Service > root dir `backend`, build `npm install`, start `npm start`.
3. Set env vars: CORS_ORIGIN=<your frontend URL>, DATABASE_FILE=/var/data/voxcheckout.db
4. Add a Persistent Disk mounted at /var/data (SQLite on Render's default disk is wiped on every deploy).
5. Health check path: /health

Note: the Express layer (src/app.js) was syntax-checked only; it was not run because
dependencies could not be installed in the build environment. Run it and report any issue.
