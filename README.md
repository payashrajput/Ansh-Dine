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
- Express API backed by PostgreSQL, with tenant-scoped restaurant data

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

- Sign in with the restaurant owner username and password configured through `ADMIN_USERNAME` and `ADMIN_PASSWORD` in your deployment environment.
- There is no universal/default production password. Use a unique, strong password and keep it private.
- New restaurant accounts created by the platform owner receive a temporary password and must change it after sign-in.

## Production on Render

Create a **Web Service** from your GitHub repository.

- Build command: `npm install && npm run build`
- Start command: `npm start`
- Environment: `NODE_ENV=production`
- Add `DATABASE_URL` (Neon pooled connection string), `JWT_SECRET` (at least 32 random characters), `DEFAULT_RESTAURANT_SLUG=ansh-dine`, `RESTAURANT_NAME`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `MASTER_ADMIN_USERNAME`, and `MASTER_ADMIN_PASSWORD`. Set `PUBLIC_URL=https://your-domain` and, if a separate frontend domain calls the API, set `CORS_ORIGINS` to a comma-separated allowlist of exact origins.
- Set `PUBLIC_URL` to the deployed website URL (for correct QR links).

The Express server serves the built React app and API from the same origin.

### Promotional reel uploads

The restaurant admin has a **Promotional reels** page. Admins can publish a secure HTTPS video URL immediately, or upload a video file using Cloudinary. To enable file uploads:

1. Create a Cloudinary account and copy your Cloud name.
2. In Cloudinary, create an **unsigned upload preset** with video uploads enabled. Restrict allowed formats and maximum file size for your needs.
3. Add these variables to the Render service environment: `VITE_CLOUDINARY_CLOUD_NAME` and `VITE_CLOUDINARY_UPLOAD_PRESET`.
4. Save the variables and redeploy so Vite includes them in the frontend build.

The app uploads video or promotional image files directly to Cloudinary and stores the resulting HTTPS media URL in PostgreSQL. Do not use an unrestricted upload preset; restrict file types, file size, and upload transformations in Cloudinary.

### PostgreSQL setup and multi-restaurant accounts

1. Create a Neon PostgreSQL project and copy its pooled connection string.
2. Run the SQL in `database/schema.sql` once in the Neon SQL Editor.
3. Add the environment variables listed in `.env.example` to Render. Keep all passwords and `DATABASE_URL` private.
4. Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` for the first Ansh Dine restaurant owner. Set a separate `MASTER_ADMIN_USERNAME` and `MASTER_ADMIN_PASSWORD` for the platform owner.
5. Deploy only after the schema and environment variables are ready.

The API now stores menu items, orders, waiter calls, reels, restaurant profiles, restaurant users, and table QR data in PostgreSQL. Restaurant-specific data is filtered using the restaurant ID from the signed server-side login token. Public customer menus use `/?restaurant=restaurant-slug`; table QR links include both restaurant slug and table number.

Platform owner endpoints:
- `POST /api/platform/login`
- `GET /api/platform/restaurants` (platform token)
- `POST /api/platform/restaurants` (platform token; creates restaurant and owner credentials)
- `PATCH /api/platform/restaurants/:id/status` (platform token)

A new restaurant owner must change the temporary password using `POST /api/admin/change-password` after sign-in. The platform login and provisioning API are available; a dedicated visual platform-owner dashboard is the next UI step.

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

## Subscription and first-login onboarding

- New restaurant workspaces start with a 14-day trial.
- On first sign-in, the restaurant owner must replace the temporary password before entering the dashboard.
- Trial expiry and subscription states are enforced by the API: expired trials, past-due, cancelled, and expired subscriptions cannot sign in, use protected dashboard APIs, place orders, or send waiter calls.
- The platform owner can activate Starter, Growth, or Pro access, restart a 14-day trial, or mark an account past due from the platform dashboard.
- The original Ansh Dine workspace is marked as the founder/demo workspace so the existing demo does not unexpectedly expire.

**Payment gateway:** these controls are subscription administration only. They do not collect money or automatically renew subscriptions. Connect a payment provider (for example Razorpay) and verify signed server-side webhooks before enabling self-serve paid subscriptions. Never mark an account paid based only on a browser redirect.


## Razorpay recurring billing

Ansh Dine supports monthly Razorpay Subscriptions for platform-managed restaurant accounts:

- Starter: ₹499/month
- Growth: ₹999/month
- Pro: ₹1,999/month

Configure these server-only variables on the Render web service:

- `RAZORPAY_KEY_ID` — use the Test Mode key ID while validating.
- `RAZORPAY_KEY_SECRET` — matching Test Mode secret; never expose it in Vite variables or the browser.
- `RAZORPAY_WEBHOOK_SECRET` — a separate secret you create when configuring the webhook in Razorpay.

Webhook URL: `https://ansh-dine.onrender.com/api/webhooks/razorpay`

Subscribe to these events in Razorpay Test Mode: `subscription.activated`, `subscription.charged`, `subscription.halted`, `subscription.cancelled`, and `subscription.completed`. The endpoint verifies the HMAC signature against the raw request body, deduplicates event IDs, and updates tenant subscription access only from verified webhook events. Platform dashboard buttons generate hosted subscription links for the selected restaurant; share the link with that restaurant owner.

Test the full lifecycle in Razorpay Test Mode before switching to Live Mode. Live keys and a separately configured Live webhook secret are required before accepting real payments. Razorpay account activation/KYC and payment-method availability are controlled by Razorpay. Review Razorpay's current [Create a Plan](https://razorpay.com/docs/api/payments/subscriptions/create-plan/) and [Create a Subscription](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/) documentation before going live.
