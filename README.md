# Ansh Dine — Digital Menu & Restaurant Admin

A responsive QR-ready restaurant menu and operations starter inspired by modern digital-menu products. It is an original implementation and does not copy Dinotify's branding or proprietary assets.

## Included features

- Customer menu with categories, search, veg/non-veg markers, bestseller labels and cart
- Customer order placement with table number, customer name and special instructions
- Waiter-call requests
- Admin login, overview, menu CRUD, dish availability, order status workflow
- Restaurant profile settings
- Table QR-code generation and PNG download
- Dark and light themes
- Express API with JSON-file persistence for a simple no-database local demo

## Requirements

- Node.js 20.19–22.x recommended
- npm

## Run on Mac / Windows

1. Extract the ZIP.
2. Open Terminal in the `ansh-dine` folder.
3. Run:

   ```bash
   npm install
   cp .env.example .env
   npm run dev
   ```

4. Open `http://localhost:5173`.

The API runs on port 4000. Vite proxies `/api` to the API server.

## Admin login

- Email: `admin@anshdine.in`
- Password: `ChangeMe123!`

Change these values in `.env` before exposing the site publicly. Also set a long random `JWT_SECRET`.

## Production on Render

Create a **Web Service** from your GitHub repository.

- Build command: `npm install && npm run build`
- Start command: `npm start`
- Environment: `NODE_ENV=production`
- Add `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `RESTAURANT_NAME`
- Set `PUBLIC_URL` to the deployed website URL (for correct QR links).

The Express server serves the built React app and API from the same origin.

### Persistence warning

The starter stores data in `server/data.json`. This is suitable for local testing and a prototype, but not reliable on ephemeral hosting: a redeploy/restart can lose data, and it is not a production multi-restaurant database. Before accepting real customer orders, migrate persistence to Supabase/PostgreSQL, add backups, rate limiting, HTTPS-only deployment, and production-grade admin account management. Never use the demo credentials in production.

## Supabase production migration

A production-ready Supabase schema and migration is intentionally a separate setup step because it requires your Supabase project URL, database design choice, and service-role secret to be configured securely as Render environment variables. Never put a Supabase service-role key in frontend code or commit it to Git.

## API quick reference

- `GET /api/health`
- `GET /api/menu?table=1`
- `POST /api/orders`
- `POST /api/calls`
- `POST /api/admin/login`
- `GET /api/admin/overview` (Bearer token)
- `POST /api/admin/menu` (Bearer token)
- `PUT /api/admin/menu/:id` (Bearer token)
- `DELETE /api/admin/menu/:id` (Bearer token)
- `PATCH /api/admin/orders/:id` (Bearer token)
- `PATCH /api/admin/calls/:id` (Bearer token)
- `PUT /api/admin/restaurant` (Bearer token)
- `GET /api/admin/qr/:table` (Bearer token)
