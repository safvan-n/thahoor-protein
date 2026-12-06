# PhonePe Payment Gateway Setup Guide (API V2 — Standard Checkout)

This guide explains how to configure, test, and go live with the **PhonePe Payment Gateway API V2 (Standard Checkout)** integration for **Thahoor Protein** (`https://thahoorprotein.in`).

> **Important Status Note**
> The code integration is complete and verified against automated sandbox-mode unit/integration tests. However, **this integration is not production-ready until you register your merchant account, configure real credentials and webhook URLs, and complete live sandbox and production verification tests.**

---

## 1. Register a PhonePe Merchant Account

1. Visit the PhonePe Business Portal: https://business.phonepe.com/
2. Sign up / log in with your business mobile number and email (`thahoorprotein@gmail.com` or your official business email).
3. Complete **Business KYC & Onboarding** (PAN, GST/Shop Act/Udyam registration, bank account details for settlements, and website URL `https://thahoorprotein.in`).
4. Request activation of **Online Payment Gateway (PG) — Standard Checkout API V2**.

---

## 2. Obtain PhonePe API V2 Credentials

1. Log in to the **PhonePe Business Dashboard**.
2. Navigate to **Developer Settings** (or **PG Integration / API Keys**).
3. Select the **Sandbox (UAT)** tab first for testing, then switch to **Production** once approved.
4. Copy the following API V2 credentials:
   - **Client ID** (`PHONEPE_CLIENT_ID`)
   - **Client Secret** (`PHONEPE_CLIENT_SECRET`)
   - **Client Version** (`PHONEPE_CLIENT_VERSION`, typically `1` unless PhonePe issues a rotated version)

> **Security Rule:** Never expose `PHONEPE_CLIENT_SECRET` or webhook credentials in the React frontend (`frontend/.env`) or commit `.env` files to GitHub. Keep them strictly on the Node.js backend.

---

## 3. Configure Backend Environment Variables

Create `backend/.env` (use `backend/.env.example` as a template):

```env
PORT=5000
FRONTEND_URL=https://thahoorprotein.in

# Firebase Admin (if not using backend/serviceAccountKey.json)
# FIREBASE_SERVICE_ACCOUNT=
ADMIN_EMAIL=admin@thahoorprotein.com

# PhonePe Payment Gateway API V2
PHONEPE_CLIENT_ID=your_phonepe_client_id
PHONEPE_CLIENT_SECRET=your_phonepe_client_secret
PHONEPE_CLIENT_VERSION=1
PHONEPE_ENV=sandbox
PHONEPE_WEBHOOK_USERNAME=choose_a_strong_webhook_username
PHONEPE_WEBHOOK_PASSWORD=choose_a_strong_webhook_password
```

For local development, set `FRONTEND_URL=http://localhost:5173`.

In `frontend/.env` (and Vercel Environment Variables), configure the backend base URL:

```env
VITE_API_URL=https://your-backend-domain.com
```
*(In local dev, `VITE_API_URL` defaults to `http://localhost:5000` if omitted.)*

---

## 4. Configure Webhook URL in PhonePe Dashboard

1. In the PhonePe Business Dashboard, open **Developer Settings -> Webhooks / Callback Configuration**.
2. Set your **Webhook URL** to your publicly reachable backend HTTPS endpoint:
   ```text
   https://<YOUR_BACKEND_DOMAIN>/api/payments/phonepe/webhook
   ```
   *(For local testing, expose `http://localhost:5000` using a tunnel like ngrok or Cloudflare Tunnel and register `<TUNNEL_URL>/api/payments/phonepe/webhook`.)*
3. Configure **Webhook Basic Auth Credentials** (Username & Password) in the PhonePe Dashboard so they match `PHONEPE_WEBHOOK_USERNAME` and `PHONEPE_WEBHOOK_PASSWORD` in `backend/.env`.
4. Enable webhook events for:
   - `checkout.order.completed`
   - `checkout.order.failed`
5. Our backend verifies every incoming webhook by comparing the incoming `Authorization` header against `SHA256("<username>:<password>")` (hex digest) using timing-safe comparison, and validates the transaction amount in paise against Firestore before updating the order.

---

## 5. Testing Sandbox Payments

1. Ensure `PHONEPE_ENV=sandbox` and your **Sandbox** credentials are in `backend/.env`.
2. Start the backend and frontend locally:
   ```bash
   npm run dev
   ```
3. Run the automated backend test suite (tests success, failure, pending, cancelled, webhook SHA-256 verification, duplicate prevention, amount tampering rejection, and transaction history):
   ```bash
   npm --prefix backend test
   ```
4. Manual end-to-end test in browser:
   - Open the storefront, add items to cart, sign in, and click **Proceed To Checkout**.
   - Enter contact details and a serviceable pincode (e.g. `690502`).
   - Select **PhonePe** and click **Pay Now**.
   - Complete/fail/cancel the payment in the PhonePe Sandbox UAT simulator.
   - Verify you are redirected to `/payment/phonepe/status?merchantTransactionId=...` and that:
     - Successful payments update the Firestore order to `paymentStatus: "PAID"` and `status: "Placed"`, and clear the cart.
     - Failed or cancelled payments do **not** mark the order paid and keep your cart intact for retry.
     - Admin Dashboard (`/admin/dashboard`) and Customer Profile (`/profile`) show the `PAID` / `FAILED` badge and transaction reference.

---

## 6. Activate Production Mode

Complete these steps **only after** PhonePe approves your KYC and enables Production API V2 keys:

1. Replace Sandbox credentials in your production backend environment with **Production** credentials from PhonePe Business Dashboard:
   - `PHONEPE_CLIENT_ID` (Production)
   - `PHONEPE_CLIENT_SECRET` (Production)
   - `PHONEPE_CLIENT_VERSION` (Production)
   - `PHONEPE_ENV=production`
   - `FRONTEND_URL=https://thahoorprotein.in`
   - Strong production values for `PHONEPE_WEBHOOK_USERNAME` and `PHONEPE_WEBHOOK_PASSWORD`
2. Register the production webhook URL `https://<YOUR_BACKEND_DOMAIN>/api/payments/phonepe/webhook` in the **Production** tab of PhonePe Developer Settings with the matching username/password.
3. Whitelist your production domain `https://thahoorprotein.in` in the PhonePe Business Dashboard if prompted.

---

## 7. Deploy the Updated Backend & Frontend

### Backend (Render / Railway / VPS / Cloud Run)
1. Build and verify:
   ```bash
   npm --prefix backend run build
   npm --prefix backend test
   ```
2. Deploy `backend/` to your Node.js hosting provider with all production environment variables from `backend/.env.example` configured (and `FIREBASE_SERVICE_ACCOUNT` JSON if `serviceAccountKey.json` is not mounted).
3. Verify health endpoint:
   ```bash
   curl https://<YOUR_BACKEND_DOMAIN>/api/health
   ```

### Frontend (Vercel)
1. Set `VITE_API_URL=https://<YOUR_BACKEND_DOMAIN>` in Vercel Project Settings -> Environment Variables.
2. Build and deploy:
   ```bash
   npm --prefix frontend run build
   ```
3. Run a **live ₹1–₹10 real-money end-to-end test** on `https://thahoorprotein.in` (success + cancellation + webhook delivery check) before announcing online payments to customers.

---

## API Endpoints Reference

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/payments/phonepe/create` | Firebase Bearer Token | Validates cart & pincode against Firestore, creates pending order & transaction, initiates PhonePe V2 checkout |
| `GET` | `/api/payments/phonepe/status/:merchantTransactionId` | Firebase Bearer Token (Owner/Admin) | Verifies payment server-to-server with PhonePe Status API and atomically syncs order |
| `POST` | `/api/payments/phonepe/webhook` | PhonePe `Authorization` SHA-256 Header | Receives S2S callbacks from PhonePe and atomically syncs order |
| `GET` | `/api/payments/phonepe/transactions` | Firebase Bearer Token | Retrieves transaction history (`?scope=admin` for all transactions) |

