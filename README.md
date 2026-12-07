# Smart Parking Management System

A complete, front-end-only Smart Parking Management System built with **plain HTML, CSS and JavaScript**. No frameworks, no build step, no backend, no dependencies.

It implements all five modules from the project proposal:

1. **Parking-space availability** — lots, zones, slots and live free / reserved / occupied status
2. **Vehicle registration** — unique plates, types, soft deactivation and reactivation
3. **Booking** — advance reservations with conflict checking, modification and cancellation
4. **Entry / exit records** — attendant check-in / check-out, active sessions and history
5. **Payment management** — tariff-based fees, grace periods, simulated gateway, receipts and reports

Three role-based views are included: **driver**, **attendant** and **administrator**.

## Run it

Open `index.html` directly in a modern browser — everything runs client-side.

If your browser restricts `localStorage` on `file://`, serve the folder instead:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

There is nothing to install and no compile step.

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
- Process payment (cash / card / UPI) through the demo gateway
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

- **Double booking** — a confirmed booking blocks any overlapping booking on the
  same slot. Non-overlapping windows on the same slot are allowed.
- **Expired bookings** — a confirmed booking whose start time passes without a
  check-in (plus the grace period) is marked expired and its slot is released.
- **Plates** — stored in upper case and unique among the driver's active vehicles.
- **Vehicles** — deactivation is soft; historical sessions and receipts are kept.
- **Fees** — billable hours are rounded up after the tariff's grace period.
  Example: 1h 20m with a 15-minute grace and ৳5/hour bills 2 hours.
- **Demo gateway** — a token beginning with `tok_decline` is rejected; anything
  else (or no token, for cash) succeeds.

## Files

| File | Purpose |
|---|---|
| `index.html` | Application shell (header, view container, modal, toast) |
| `style.css` | Design system, layout, responsive and print styles |
| `data.js` | Seed data, localStorage store, validation and business logic |
| `app.js` | State, authentication, role checks and workflows |
| `view.js` | Hash router, all screens, modals and delegated event handling |

## Persistence

Data is stored in the browser under:

- `spms_data_v2` — users, vehicles, lots, zones, slots, bookings, sessions,
  payments and tariffs
- `spms_session_v2` — the signed-in user id

Clear those keys, or use **Administration → Reset demo data**, to return to the
seeded state.

## Notes

This is the presentation tier of the project. A production deployment would move
authentication, payments and persistence to a server-side API and database; the
previous Django/DRF prototype has been replaced by this self-contained
HTML/CSS/JavaScript application.
