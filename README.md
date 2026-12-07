# Ansh Dine — Digital Menu & Restaurant Admin

A responsive QR-ready restaurant menu and operations starter inspired by modern digital-menu products. It is an original implementation and does not copy Dinotify's branding or proprietary assets.

## Included features

- Customer menu with categories, search, veg/non-veg markers, bestseller labels and cart
- Dedicated customer checkout page and order placement with table number, customer name and special instructions
- Customer My Orders page with status tracking on the same browser/device
- Restaurant promotional reels: customers can watch videos; admins can publish/delete reels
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

### Promotional reel uploads

The restaurant admin has a **Promotional reels** page. Admins can publish a secure HTTPS video URL immediately, or upload a video file using Cloudinary. To enable file uploads:

1. Create a Cloudinary account and copy your Cloud name.
2. In Cloudinary, create an **unsigned upload preset** with video uploads enabled. Restrict allowed formats and maximum file size for your needs.
3. Add these variables to the Render service environment: `VITE_CLOUDINARY_CLOUD_NAME` and `VITE_CLOUDINARY_UPLOAD_PRESET`.
4. Save the variables and redeploy so Vite includes them in the frontend build.

The app uploads video files directly to Cloudinary and stores the resulting HTTPS video URL with the reel record. Do not use an unrestricted upload preset. Reel metadata currently uses the same JSON-file persistence as the rest of this prototype; migrate it to Supabase/PostgreSQL before production use.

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

## WhatsApp order confirmations

Customer checkout asks for a WhatsApp number and explicit consent. To send confirmations automatically, configure these server-side variables in Render:

- `WHATSAPP_PHONE_NUMBER_ID`: your WhatsApp Business phone-number ID from Meta.
- `WHATSAPP_ACCESS_TOKEN`: a server-side token with WhatsApp messaging permission. Never put this in a `VITE_*` variable or frontend code.
- `WHATSAPP_TEMPLATE_NAME`: an approved Utility template name (default `ansh_order_confirmation`).
- `WHATSAPP_TEMPLATE_LANGUAGE`: template language (default `en_US`).
- `WHATSAPP_GRAPH_API_VERSION`: Graph API version (default `v27.0`).

Create and get approval for a Utility template named `ansh_order_confirmation` with this body and four positional variables:

`Hi {{1}}, we received your order {{2}}. Items: {{3}}. Total: {{4}}. Thank you for ordering with Ansh Dine.`

The backend sends the order through Meta's WhatsApp Cloud API using that approved template. If credentials or the approved template are missing, the order is still accepted and visible to the restaurant, but no WhatsApp message is sent.

In the admin dashboard, click **Enable sound alerts** once after opening the dashboard. Browsers require a user gesture before playing audio. New orders and waiter calls then use different tones. Admin data refreshes automatically every 8 seconds while an admin page is open.