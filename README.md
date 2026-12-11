# SmartPark

SmartPark is a MERN campus parking reservation app with role-based access, live slot availability, price estimates, verified Razorpay checkout, QR check-in, EV charging, monthly passes, reports, notifications, and feedback.

## Requirements

- Node.js 20.19+ or 22.12+ (required by Vite 8)
- MongoDB local service or MongoDB Atlas
- Razorpay test account/API keys for online checkout (the app does not contain payment credentials)

## Install and configure

From the project root:

```powershell
npm run install:all
Copy-Item server\.env.example server\.env
```

Set the following values in `server\.env`:

```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/smartpark
JWT_SECRET=replace_with_a_long_random_secret
CLIENT_URL=http://localhost:5173
CAMPUS_TIME_ZONE=Asia/Kolkata
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=change_this_password
RAZORPAY_KEY_ID=rzp_test_your_key_id
RAZORPAY_KEY_SECRET=your_razorpay_test_key_secret
```

Use the **test-mode** key ID and secret from the Razorpay dashboard. Keep secrets in the ignored backend `.env` file; never add them to source control. Razorpay checkout and UPI are unavailable until valid keys are set.

Make sure MongoDB is running, then seed the administrator, parking zones, regular slots, and EV charging slots:

```powershell
npm run seed
```

The seed is idempotent and uses `ADMIN_EMAIL`/`ADMIN_PASSWORD`. To add missing parking slots without changing existing slots or creating an administrator:

```powershell
npm run seed:slots
```

## Run the application

From the project root, run both services with one command:

```powershell
npm run dev
```

Open `http://localhost:5173`. The API health check is `http://localhost:5000/api/health`.

## Main pages

- `/register`, `/login`, `/admin-login` — user registration and role-specific sign in
- `/dashboard` — user bookings, upcoming reservations, availability, and spending
- `/slots`, `/map`, `/bookings`, `/calendar` — parking, availability, and reservation management
- `/payments`, `/passes`, `/notifications`, `/feedback` — user billing and account activity
- `/bookings/:id/invoice` — printable receipt and confirmed reservation QR
- `/admin` — occupancy, user, reservation, and daily/weekly/monthly revenue metrics
- `/admin/slots`, `/admin/ev-slots`, `/admin/users`, `/admin/bookings` — management tools
- `/admin/pricing`, `/admin/payments`, `/admin/scan`, `/admin/feedback`, `/admin/reports` — pricing, revenue, QR verification, support, and reports

Assign parking slots to North, South, East, or West when creating or editing them in **Manage slots**. Existing slots are grouped from a directional location name when possible; other legacy slots remain under **Unassigned zone** until assigned.

## Pricing and reservation rules

Default hourly parking rates are Bike ₹10, Car ₹20, SUV ₹30, Electric Vehicle ₹15, Truck ₹40, Bus ₹50, and Auto ₹15. Defaults for EV charging (₹25/hour), late exit (₹50 per started hour), and a one-month pass (₹3,000) are configurable by an administrator. A monthly pass covers the parking portion of eligible reservations; EV charging and late-exit fees are separate.

Reservations can be made up to 7 days in advance. Reservation duration is billed proportionally to the minute, rounded to paise. Coupons can apply a fixed or percentage discount, optional maximum, and usage limit. Booking prices are snapshotted at reservation time. Online payment orders are verified against Razorpay on the backend; reservations remain pending until verified. Complete payment from the booking flow or the bookings page within 10 minutes to confirm the reservation. A valid QR code can check in a confirmed booking once and only during its reserved time window.

Slot availability refreshes every 10 seconds. Reservation expiry and upcoming-expiry reminders are evaluated when authenticated APIs are requested; this local app does not send email or push notifications. The QR scanner requires camera permission and a secure browser context (localhost is allowed).

## Deployment

Use MongoDB Atlas or another secured MongoDB deployment. Configure backend environment variables in the hosting provider, use a long random `JWT_SECRET`, set `CLIENT_URL` to the deployed frontend origin, and supply Razorpay **live** keys only for a deliberate production launch. Do not copy test keys or secrets into frontend variables. Build the client with `npm run build --prefix client`; start the API with `npm start --prefix server`.
