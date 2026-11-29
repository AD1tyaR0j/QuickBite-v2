# 🍔 QuickBite — Setup & Run Guide

Welcome to the QuickBite predictive ordering application! This guide explains exactly how to start the project and where to navigate to test both the customer and vendor sides.

---

## 🚀 1. How to Run the Application

The project is split into two parts: the Node.js backend (`backend/`) and the React/Vite frontend (`frontend/`). You need to run **both** simultaneously in two separate terminal windows.

### Terminal 1 — Start the Backend (API Server)

1. Navigate to the backend folder:
   ```bash
   cd backend
   ```
2. Install dependencies (first time only):
   ```bash
   npm install
   ```
3. Start the server:
   ```bash
   node server.js
   ```
   ✅ Backend runs on **`http://localhost:3001`**

### Terminal 2 — Start the Frontend (User Interface)

1. Open a **new** terminal and navigate to the frontend folder:
   ```bash
   cd frontend
   ```
2. Install dependencies (first time only):
   ```bash
   npm install
   ```
3. Start the Vite dev server:
   ```bash
   npm run dev
   ```
   ✅ Frontend runs on **`http://localhost:5173`**

   The dev server proxies `/api` to your **local** backend (`http://localhost:3001`).
   To develop against the deployed backend instead, set `VITE_DEV_PROXY_TARGET=https://quickbite-v2.onrender.com` in `frontend/.env`.

> **Tip:** From the repo root, `npm run dev` starts both servers together.

> **PowerShell users:** If `npm` is blocked by execution policy, use `node` directly:
> ```bash
> # Backend
> node server.js
> # Frontend
> node node_modules/vite/bin/vite.js
> ```

---

## 📱 2. Where to Go (URLs)

Once both servers are running, open your browser.

### 🙍‍♂️ Customer Side
**URL:** [http://localhost:5173/](http://localhost:5173/)

What you can do:
- Browse all 5 cafeterias with live crowd ratings and EPT wait times.
- Add items to your cart from any shop's menu.
- Place an order — the system calculates a realistic prep time using the Smart EPT engine.
- Track your live order on the countdown radar screen.

---

### 🔑 Demo Logins

The database seeds itself on first run (`backend/quickbite.db`; delete it to reset).
Log in at [http://localhost:5173/login](http://localhost:5173/login).

**Customer:** `aditya@quickbite.com` / `adi@123` (also `smriti@quickbite.com` / `smriti123`)

**Vendors** (use the *Vendor* tab on the login screen):

| Shop | Username | Password |
| :--- | :--- | :--- |
| Kitchen Kukkries | `kukkries` | `kukkries123` |
| Kunj Burger Point | `burgerpoint` | `burger123` |
| Doctor Dosa | `doctordosa` | `dosa123` |
| Millennials Cafe | `millennials` | `cafe123` |
| Momo & Shakes Corner | `momoshakes` | `momo123` |
| Shree Balaji Cafeteria | `balaji` | `balaji123` |
| The Kathi Roll Co. | `kathiroll` | `kathi123` |

---

### 👨‍🍳 Vendor Side (Live Dashboards)

Each cafeteria has its own vendor dashboard (log in as that shop's vendor first — you're redirected to your own shop automatically):

| Shop | Vendor Dashboard URL |
| :--- | :--- |
| 🥟 Kitchen Kukkries | [http://localhost:5173/vendor/kitchen-kukkries/live](http://localhost:5173/vendor/kitchen-kukkries/live) |
| 🍔 Kunj Burger Point | [http://localhost:5173/vendor/kunj-burger-point/live](http://localhost:5173/vendor/kunj-burger-point/live) |
| 🫓 Doctor Dosa | [http://localhost:5173/vendor/doctor-dosa/live](http://localhost:5173/vendor/doctor-dosa/live) |
| ☕ Millennials Cafe | [http://localhost:5173/vendor/millennials-cafe/live](http://localhost:5173/vendor/millennials-cafe/live) |
| 🧋 Momo & Shakes Corner | [http://localhost:5173/vendor/momo-shakes-corner/live](http://localhost:5173/vendor/momo-shakes-corner/live) |

What you can do:
1. **Watch live orders** land in your **"Preparing"** queue when a customer places an order.
2. **Advance order status:** `Preparing → Almost Ready → Ready → Completed`
3. **Add Offline Orders:** Log physical walk-in orders to organically bump up EPT for incoming online users.
4. **Manage menu items** — add, edit, or remove items from the Menu tab.
5. **Toggle Dark Mode** from the Profile screen.

---

## ✨ QuickBite AI

**For students — the ✨ button** (bottom-right on every customer screen) opens a chat.
Ask things like *"I have 10 minutes before class"*, *"hungry, budget ₹100"* or
*"where's my order?"*. The assistant looks up live menus, prices, sold-out items and
kitchen wait times, then shows **Add to cart** cards you can check out in one tap.

**For vendors — AI Insights** on the Live Kitchen screen turns the shop's sales, queue
and menu numbers into 3–4 concrete tips (staffing, menu, pricing, operations).

### Turn on the full Claude-powered AI

Set an Anthropic API key on the backend (Render → Environment, or `backend/.env`):

```bash
ANTHROPIC_API_KEY=sk-ant-...
```

Without a key both features still work using a built-in rule-based engine (the chat
header says **Smart suggestions** instead of **Powered by Claude**). The app also falls
back to it automatically if the AI service is unreachable.

How it works: `backend/ai.js` runs a Claude agent (Anthropic SDK tool runner) with five
tools — `list_shops`, `search_menu`, `estimate_wait`, `get_my_orders`, `suggest_cart` —
that read QuickBite's own database, so answers always use live data. It uses
`claude-opus-5-5` at low effort for snappy replies (override with `AI_MODEL`), with
server-side refusal fallbacks enabled. AI endpoints are rate limited to 30 requests per
10 minutes per user to keep costs predictable.

---

## 📱 Mobile App (Android & iOS)

QuickBite ships as a native app via **Capacitor** (`frontend/android`, `frontend/ios`).
The app bundles the UI and talks to the deployed backend at `VITE_API_URL`
(`frontend/.env.production`, currently `https://quickbite-v2.onrender.com`).

**What the app adds on top of the website**
- Branded QuickBite icon (adaptive on Android) and splash screen
- System notifications while the app is in the background: customers hear when an
  order is accepted / ready, vendors when a new order lands. Tapping one opens that order.
- Offline banner when the phone loses signal, haptics, native status bar and back button

### Build an installable Android APK

Requirements: **JDK 21** and the **Android SDK** (easiest: install Android Studio).

```bash
cd frontend
npm run android:apk
```

The APK lands at `frontend/android/app/build/outputs/apk/debug/app-debug.apk`.
Copy it to a phone and open it (allow "Install unknown apps"). Debug builds install
as **QuickBite (Dev)** next to any release build.

Other commands (run in `frontend/`):

| Command | What it does |
| :--- | :--- |
| `npm run android:open` | Build the web app, sync, open in Android Studio |
| `npm run android:run` | Build and launch on a connected phone / emulator |
| `npm run android:release` | Signed release `.aab` (Play Store) + `.apk` — needs `android/keystore.properties` |
| `npm run ios:open` | Build, sync and open in Xcode (macOS only) |
| `npm run assets:generate` | Regenerate icons + splash from `frontend/assets/` |

> Changed any React code? Re-run one of the commands above — they rebuild the web
> bundle and copy it into the native project (`cap sync`) before building.

### Point a debug build at your laptop's backend

Debug builds allow plain HTTP, so on the same Wi-Fi you can build with
`VITE_API_URL=http://<your-laptop-LAN-IP>:3001 npm run android:apk`
(release builds only allow HTTPS). If the app can't reach the server it shows a
**Connection Failed** dialog where you can type a different backend URL.

### Release signing (Play Store)

Create a keystore once and keep it safe — every future update must be signed with it:

```bash
keytool -genkey -v -keystore frontend/android/quickbite-release.jks -alias quickbite -keyalg RSA -keysize 2048 -validity 10000
```

Then create `frontend/android/keystore.properties` (git-ignored):

```properties
storeFile=../quickbite-release.jks
storePassword=your-store-password
keyAlias=quickbite
keyPassword=your-key-password
```

Bump `versionCode` / `versionName` in `frontend/android/app/build.gradle` for each release.

---

## ⚡ Live Updates

Vendor dashboards and the customer order tracker receive changes instantly over
**Server-Sent Events** (`GET /api/events?token=<jwt>`): new orders pop up on the
vendor's screen and status changes reach the customer's tracker without a refresh.
A slow background poll remains as a fallback if the stream drops.

Vendors can mark the shop **Closed** (Settings) or an item **Sold out** (Menu tab);
customers see this immediately and the API refuses those orders.

## 🧪 Running Tests

```bash
cd backend
npm test
```

The suite runs against a throwaway database and covers EPT, order validation,
access control, password reset, login rate limiting, and live events.

---

## 🧠 3. How the EPT Algorithm Works

The Smart EPT (Estimated Prep Time) uses a **batching + capacity-aware parallel** model:

### Step 1 — Batching (same item, multiple qty)
```
effective_parallel = min(quantity, cooks)
item_time = (quantity / effective_parallel) × prep_time × 1.1
```

### Step 2 — Combine all items (SUM / cooks)
```
optimized_prep_time = SUM(all item_times) / cooks
```
This reflects how a kitchen shares cook capacity across multiple different dishes.

### Step 3 — Final EPT
```
EPT = ((pending queue time + offline load) / cooks) + optimized_prep_time
```
The queue includes every order that still occupies the kitchen (**Pending** and **Preparing**), so EPT rises as soon as orders are placed.

### Edge Case — Empty Queue
If no orders are pending, EPT defaults to the **minimum prep time from the shop's menu** (never shows 0 mins).

---

## 💡 4. Pro Testing Tip

For the best experience, open **two side-by-side browser windows**:
- **Left:** [http://localhost:5173/](http://localhost:5173/) ← Customer view
- **Right:** [http://localhost:5173/vendor/kitchen-kukkries/live](http://localhost:5173/vendor/kitchen-kukkries/live) ← Vendor view for Kitchen Kukkries

Place an order as a customer and watch it instantly appear on the vendor dashboard. Advance its status to **"Ready"** and see the customer tracker update in real time!

---

## 🔌 5. API Endpoints (Backend Reference)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| GET | `/api/health` | Health check |
| GET | `/api/shops` | All shops with live EPT |
| GET | `/api/shops/:id` | Single shop details |
| GET | `/api/shops/:id/menu` | Menu items for a shop |
| POST | `/api/orders` | Place a new order |
| GET | `/api/orders/:id` | Get order by ID |
| PATCH | `/api/orders/:id/status` | Update order status |
| GET | `/api/orders?shopId=X` | All orders for a vendor |
| POST | `/api/menu` | Add menu item |
| PUT | `/api/menu/:id` | Update menu item |
| DELETE | `/api/menu/:id` | Delete menu item |
| POST | `/api/offline-load` | Log offline/walk-in orders |
| GET | `/api/offline-load/:shopId` | Active offline loads |
| GET | `/api/events?token=` | Live order events (SSE) |
| POST | `/api/ai/chat` | QuickBite AI assistant |
| GET | `/api/ai/vendor-insights` | AI tips for the vendor's shop |
| GET | `/api/ai/status` | Whether full AI (`ai`) or built-in (`basic`) mode is active |
| GET | `/api/ept` | Compute EPT for a single item |
| POST | `/api/ept-cart` | Compute EPT for a full cart |

> **Production:** the server refuses to start with `NODE_ENV=production` unless `JWT_SECRET` is set.
> Login and password-reset endpoints allow 10 attempts per 15 minutes per account and IP.
