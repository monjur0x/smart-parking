# Smart Parking Management System

A Smart Parking Management System built with **plain HTML, CSS and JavaScript** on the front end and a **Node + Express API** backed by **Neon Postgres**. No front-end build step and no frameworks.

It implements all five modules from the project proposal:

1. **Parking-space availability** — lots, zones, slots and live free / reserved / occupied status
2. **Vehicle registration** — unique plates, types, soft deactivation and reactivation
3. **Booking** — advance reservations with conflict checking, modification and cancellation
4. **Entry / exit records** — attendant check-in / check-out, active sessions and history
5. **Payment management** — tariff-based fees, grace periods, simulated gateway, receipts and reports

Three role-based views are included: **driver**, **attendant** and **administrator**.

## Stack

| Layer | Technology |
|---|---|
| UI | HTML + CSS + vanilla JavaScript (classic scripts, no build) |
| API | Node.js + Express |
| Database | Neon Postgres (normalized tables) |
| Auth | scrypt password hashing + opaque bearer tokens stored in Postgres |

## Setup

Requirements: **Node.js 22+** and a **Neon project**.

1. Get your connection string: Neon Console → your project → **Connect** → copy the `postgresql://…` string.
2. Create `.env` in the project root:
   ```bash
   cp .env.example .env
   # then edit .env and set DATABASE_URL to your Neon connection string
   ```
3. Install, validate and run:
   ```bash
   npm install
   npm run build   # syntax-checks every script and confirms the schema is present
   npm start
   ```
4. Open **http://localhost:3000**

`npm start` loads `.env.local` first, then `.env`. If you use the Neon CLI, `neon init` + `neon deploy` pull the connection variables into `.env.local` for you.

On first start the server creates the schema (`server/schema.sql`) and seeds the demo data automatically. The app must be served by the backend — opening `index.html` from disk will not work because state comes from the API.

## Deploy on Vercel

The API runs as one Vercel function: `api/index.js` wraps the same Express app. `npm run build` stages the browser assets into `public/` (the static output directory), and `vercel.json` routes only `/api/*` to the function. Vercel preserves the original URL inside the function, so `/api/...` routes behave exactly as they do locally. Source files, configs and env files are never in `public/`, so they are not exposed.

1. Push the project to GitHub and import the repository on Vercel (framework preset **Other**).
2. Add the environment variable `DATABASE_URL` in the Vercel project settings (the pooled Neon connection string; the Neon ↔ Vercel integration can inject it automatically).
3. Deploy. The first request creates the schema and seeds demo data if the database is empty.

Or from the CLI:

```bash
npx vercel login
npx vercel link
npx vercel env add DATABASE_URL   # paste the Neon connection string
npx vercel --prod
```

To create the schema ahead of the first request instead of lazily on a cold start:

```bash
DATABASE_URL='postgresql://…' npm run db:migrate
```

## Demo accounts

Password for every seeded account is `password`.

| Email | Role |
|---|---|
| `alice@example.com` | Driver |
| `bob@example.com` | Attendant |
| `carol@example.com` | Administrator |
| `maya@example.com` | Driver |

You can also register a new account, or use the one-click demo buttons on the sign-in screen.

## Features

### Driver

- Browse live availability by lot, zone, slot type and status
- Reserve a slot for a date/time window with overlap prevention
- Modify or cancel confirmed bookings
- Register, edit, deactivate and reactivate vehicles
- See tariff-based parking fees and receipts

### Attendant

- Check a vehicle in by plate and slot
- Check vehicles out, with automatic fee calculation
- Process payment (cash / card / bKash) through the demo gateway
- View active sessions and filter the full entry/exit history
- Export session history as CSV

### Administrator

- Manage users and roles, activate/deactivate accounts
- Create lots and zones, add slot blocks, delete empty lots
- Edit per-vehicle-type tariffs and grace periods
- View all payments, unpaid sessions and printable receipts
- Reports: occupancy, revenue today / last 7 days / this month / all time,
  usage metrics and payment-method breakdown
- Export payments and sessions as CSV
- Reset the demo data to its seeded state

## Business rules

All rules live in `data.js` and are executed by the server, so the API is authoritative:

- **Double booking** — a confirmed booking blocks any overlapping booking on the
  same slot. Non-overlapping windows on the same slot are allowed.
- **Expired bookings** — a confirmed booking whose start time passes without a
  check-in (plus the grace period) is marked expired and its slot is released.
- **Plates** — stored in upper case and unique among active vehicles.
- **Vehicles** — deactivation is soft; historical sessions and receipts are kept.
- **Fees** — billable hours are rounded up after the tariff's grace period.
  Example: 1h 20m with a 15-minute grace and ৳5/hour bills 2 hours.
- **Demo gateway** — a token beginning with `tok_decline` is rejected; anything
  else (or no token, for cash) succeeds.

## Database schema

Normalized tables, created automatically from `server/schema.sql`:

| Table | Purpose |
|---|---|
| `users` | Accounts, roles, `password_hash`, active flag |
| `auth_tokens` | Bearer sessions with expiry |
| `vehicles` | Plates owned by users |
| `lots` / `zones` / `slots` | Facility hierarchy and live slot status |
| `bookings` | Reservations and status |
| `sessions` | Entry/exit records and fees |
| `payments` | Completed payments |
| `tariffs` | Rate and grace per vehicle type |

## API

All endpoints are under `/api`. Mutations require `Authorization: Bearer <token>`;
responses include the refreshed state snapshot so the UI stays in sync.

| Method | Path | Role |
|---|---|---|
| GET | `/health`, `/state` | public |
| POST | `/auth/register`, `/auth/login` | public |
| POST | `/auth/logout`, GET `/auth/me`, PATCH `/auth/profile` | signed in |
| GET/POST | `/users`, PATCH `/users/:id/role`, `/users/:id/active` | administrator |
| GET/POST | `/vehicles`, PATCH `/vehicles/:id`, `/vehicles/:id/active` | driver / administrator |
| GET | `/facility`, `/tariffs` | public |
| POST | `/facility/lots`, `/facility/zones`, `/facility/slots`, DELETE `/facility/lots/:id` | administrator |
| PATCH | `/slots/:id/status` | attendant / administrator |
| GET/POST | `/bookings`, PATCH/DELETE `/bookings/:id` | driver / administrator |
| GET | `/sessions` | attendant / administrator |
| POST | `/sessions/checkin`, `/sessions/:id/checkout`, `/sessions/:id/pay` | attendant / administrator |
| PATCH | `/tariffs/:id` | administrator |
| GET | `/reports` | attendant / administrator |
| POST | `/reset` | administrator |

## Security notes

- Passwords are hashed with **scrypt** (salt + 64-byte key) and never returned by the API.
- Sessions use random opaque tokens stored in `auth_tokens` and expire after 7 days.
- Role checks are enforced **server-side**, not only in the UI.
- Public registration lets you pick a role for demo convenience; in production it would
  force `driver` and assign other roles via an administrator.
- Use `.env` / `.env.local` for secrets — both are gitignored, and `.env*` files are never served over HTTP.

## Files

| File | Purpose |
|---|---|
| `index.html` | Application shell (header, view container, modal, toast) |
| `style.css` | Design system, layout, responsive and print styles |
| `data.js` | Shared business rules and validation (browser + server) |
| `api.js` | Browser API client (bearer token + fetch) |
| `app.js` | Client controller: state, auth, role checks, workflows |
| `view.js` | Hash router, screens, modals, delegated events |
| `server/index.js` | Local entry point (boots the app and listens) |
| `server/app.js` | Express app: static hosting and REST routes |
| `api/index.js` | Vercel serverless entry point (exports the Express app) |
| `vercel.json` | Vercel output directory (`public/`), function config and `/api/*` routing |
| `server/db.js` | Neon pool, schema, state hydration and persistence |
| `server/auth.js` | Token sessions and role middleware |
| `server/passwords.js` | scrypt hashing/verification |
| `server/schema.sql` | Normalized Postgres schema |
| `scripts/build.mjs` | `npm run build`: syntax check + schema presence |
| `scripts/migrate.mjs` | `npm run db:migrate`: create schema / seed once |

## Notes

Data is stored in **Neon Postgres**, so it is shared across browsers and devices.
**Administration → Reset demo data** restores the seeded state (and signs you out).
