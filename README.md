# PayShakti

A clean, mobile-first full-stack wallet, OTP login, order ledger, rewards, and referral Progressive Web App (PWA) built from scratch with your own code.

Inspired by the 5-tab layout and warm saffron/espresso palette observed in static analysis of `ShaktiPay.apk` — built **without** any third-party wallet WebView credential logins, token-capture plugins, floating screen overlays, or unsafe permissions.

> **Sandbox Ledger Mode:** Balances, deposits, payouts, and reward credits run against a local SQLite ledger. No real bank or UPI money moves until you connect a licensed payment gateway.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Installable PWA (`manifest.webmanifest` + Service Worker)
- **Backend:** Node.js 24 (`node:sqlite` built-in SQLite in WAL mode — zero native C++ build issues), Express 5, TypeScript, Zod, `node:crypto` (`scrypt` + HMAC-SHA256 + CSPRNG OTP)
- **SMS / OTP Adapter:** Pluggable `dev` (console + on-screen demo banner), `twilio`, or `msg91`

---

## Quick Start (Local Development or Production)

### 1. Prerequisites
- **Node.js** `>= 22.12.0` (Node 24 LTS recommended; this machine has `v24.22.3`)

### 2. Install & Build
From the `PayShakti` folder:

```powershell
# Copy environment config (optional for local dev mode)
Copy-Item .env.example .env

# Install dependencies (backend + frontend)
npm.cmd run install:all

# Build both backend (dist/) and frontend (dist/)
npm.cmd run build
```

### 3. Run the App
```powershell
npm.cmd start
```
The single Express server serves both the REST API (`/api/*`) and the compiled mobile PWA on **`http://localhost:3000`**.

### 4. Run Automated Tests
With the server running:
```powershell
npm.cmd test
```
(`scripts/smoke-test.mjs` verifies health, PWA assets, OTP send/cooldown/verify, register with referral code, password login, profile, PIN set/verify, newcomer bonus, wallet CRUD, deposit & settle, payout PIN + freeze + cancel refund, task rewards, stats 7d, team referrals, points ledger, messages, support tickets, and logout.)

---

## Enabling Real SMS OTP Delivery

Edit `.env` (copied from `.env.example`):

### Option A — Local Testing (`dev`, default)
```env
SMS_PROVIDER=dev
```
Generates a real 6-digit CSPRNG OTP, hashes it in SQLite with a 5-minute expiry, enforces a 30-second resend cooldown and 5-attempt limit, logs it to the server console, **and** displays a clear `DEV MODE` badge on the login screen so you can test instantly at zero cost.

### Option B — Twilio (Global / India)
```env
SMS_PROVIDER=twilio
TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=your_auth_token
TWILIO_FROM_NUMBER=+1XXXXXXXXXX
```

### Option C — MSG91 (India DLT)
```env
SMS_PROVIDER=msg91
MSG91_AUTH_KEY=your_msg91_auth_key
MSG91_TEMPLATE_ID=your_dlt_approved_template_id
```

Always set a strong random `TOKEN_SECRET` in production:
```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## Sharing on Mobile Phones

### 1. Same Wi-Fi Network (Instant)
1. Start the server (`npm.cmd start`).
2. Find your PC's Wi-Fi IP (`ipconfig` → IPv4 Address).
3. On any phone connected to the same Wi-Fi, open:
   `http://<YOUR-LAN-IP>:3000`
4. **Install to Home Screen:**
   - **Android Chrome:** Menu (⋮) → **Install app** / **Add to Home screen**
   - **iPhone Safari:** Share button → **Add to Home Screen**

### 2. Share with Anyone Anywhere (Cloud Hosting)
The included `Dockerfile` deploys the entire frontend + backend + persistent SQLite volume (`/data`) on any container host (Render, Railway, Fly.io, VPS):

```bash
docker build -t payshakti .
docker run -d -p 3000:3000 -v payshakti-data:/data \
  -e NODE_ENV=production \
  -e TOKEN_SECRET="your-random-secret" \
  -e SMS_PROVIDER=twilio \
  payshakti
```
Once deployed on HTTPS, every visitor gets a full installable mobile app with working offline shell and shareable referral links (`https://your-domain/?ref=CODE`).

### 3. Optional: Package as an Android `.apk` (Capacitor)
If you want a standalone `.apk` pointing at your hosted backend URL:
1. Inside `frontend/`, install Capacitor:
   ```powershell
   npm.cmd install @capacitor/core @capacitor/cli @capacitor/android
   npx.cmd cap init PayShakti com.yourname.payshakti --web-dir dist
   npx.cmd cap add android
   ```
2. Build `frontend/` (`npm.cmd run build:frontend`) and sync (`npx.cmd cap sync android`).
3. Open `frontend/android` in Android Studio (or run `gradlew assembleDebug`) with a compatible JDK (Android Gradle Plugin requires JDK 17/21).
4. Set `server.url` in `capacitor.config.json` to your live HTTPS PayShakti URL so the APK connects to your live backend and OTP service.

---

## API Overview

| Group | Endpoints |
| --- | --- |
| **Health** | `GET /api/health` |
| **Auth** | `POST /api/auth/send-otp`, `/login-otp`, `/register`, `/login`, `/forgot-password`, `/logout`, `GET /api/auth/me` |
| **Home** | `GET /api/home/summary`, `POST /api/home/tasks/:taskId/claim`, `POST /api/home/newcomer-reward/claim` |
| **Orders** | `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders`, `POST /api/orders/:id/submit`, `POST /api/orders/:id/cancel` |
| **Wallets** | `GET /api/wallets`, `POST /api/wallets`, `PATCH /api/wallets/:id`, `DELETE /api/wallets/:id` |
| **Stats & Team** | `GET /api/stats?days=7\|30`, `GET /api/team` |
| **User** | `PATCH /api/user/profile`, `POST /api/user/pin/set`, `POST /api/user/pin/verify`, `GET /api/user/points`, `GET /api/user/messages`, `POST /api/user/messages/:id/read`, `POST /api/user/messages/read-all`, `GET /api/user/support`, `POST /api/user/support` |

---

## Project Structure

```
PayShakti/
├── package.json              # Root scripts
├── Dockerfile                # Production single-container deploy
├── .env.example              # Environment configuration template
├── README.md                 # Setup, SMS, sharing, and APK guide
├── backend/src/
│   ├── index.ts              # Express server + security headers + PWA static serve
│   ├── config.ts             # .env + environment config loader
│   ├── db.ts                 # node:sqlite schema, WAL, seed tasks & notices
│   ├── security.ts           # scrypt, HMAC-SHA256, CSPRNG OTP, token hashing
│   ├── services/sms.ts       # dev / twilio / msg91 adapter
│   ├── middleware/auth.ts    # Bearer token verification + rate limiter
│   └── routes/               # auth, home, orders, wallets, stats, user
├── frontend/
│   ├── public/               # manifest.webmanifest, sw.js, icons/
│   └── src/
│       ├── api.ts, types.ts, index.css, main.tsx, App.tsx
│       ├── context/AuthContext.tsx
│       ├── components/       # AppShell, UI, PinModal
│       └── pages/            # Splash, Auth, Home, Payment, Wallet, Stats, My
└── scripts/
    └── smoke-test.mjs        # Automated 60-assertion end-to-end API test
```
