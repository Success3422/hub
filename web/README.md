# Hub web app

Church membership, attendance and giving. React 19 + TypeScript + Vite. This is the approved Hub prototype turned into a typed web app:
every screen, interaction and animation is in, and all mock data is out. Screens read from a typed API layer and show loading,
empty and error states until the backend is connected.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-checks, then builds to dist/
npm run preview
```

Copy `.env.example` to `.env` and set:

| Variable | Meaning |
|---|---|
| `VITE_API_URL` | Backend base URL, no trailing slash. Production is `https://hub-api-b2iv.onrender.com`. **Empty** = built-in empty API: the app runs, every list is empty, every action succeeds, but no real account, demo sandbox or payment happens. |
| `VITE_ENABLE_DEMO` | `false` hides **Explore Demo** and the demo account chips on the login screen. |
| `VITE_BASE` | Base path the app is served from. Default `/`; the GitHub Pages workflow sets `/hub/`. |

Hosting: it is a single-page app with real URLs (`/app/member/give`, `/flow/login`; under `/hub/` on GitHub Pages, where the router strips the base prefix). Configure your host to serve `index.html` for unknown paths.

## How it is organised

```
src/
  main.tsx, App.tsx        providers, route table, phone frame
  router.ts                tiny history-API router (no dependency)
  config.ts, config-tabs.ts  env flags, product defaults, tab bars per role
  types.ts                 every DTO the backend sends or receives
  firebase.ts              Firebase web config (public) + auth instance + demo flag
  api/                     HubApi contract, http client, empty client, provider
  state/                   session (role, demo, church), toast, phone root
  hooks/                   useLoad (fetch on open), useNav, useOnline
  components/ui/           Button, Card/ListRow/Pill/Gate, Controls, Sheet, Icon
  components/charts/       Sparkline, AttendanceBars, MoneyBars, Donut, QrCode
  components/layout/       PhoneFrame, SidePanel, TabBar, ChurchBar, headers
  screens/                 one file per area: auth, setup, member, admin, treasurer, super
  styles/app.css           the approved design system, unchanged from the prototype
```

Navigation: tab screens live at `/app/:role/:tab`; full-screen flows at `/flow/:id`. Use `useNav()`:
`nav.go('login')`, `nav.tab('member', 'give')`, `nav.exit('admin', 'dashboard', 'Church created')` (navigate and show a toast).
Add a screen by adding a component and one line in `src/screens/registry.tsx`.

Data: a screen calls `useLoad((api) => api.member.home())` and wraps its content in `<Gate state={state}>`.
Actions call `api.x.y()` and show a toast on success or failure. Nothing imports a fixture.

## Wiring (auth, API, payments)

Set `VITE_API_URL` and the screens talk to the backend through `src/api/http.ts`. Read `docs/API.md` for the endpoints;
the types in `src/types.ts` are the contract. There are no cookies: every request sends `Authorization: Bearer <Firebase ID token>`.

- **Auth is Firebase** (web SDK, config in `src/firebase.ts` for project `hub-church-reecy`, app `hub-web`; a Firebase web
  config is public, it is not a secret). Sign-up creates the Firebase user, sets the display name, posts the profile to
  `POST /auth/profile`, then the verify screen requests a 6-digit email OTP from hub-api
  (`POST /auth/email-otp/request` + `/verify`; hashed at rest, 10-min expiry, 5 attempts, 60s resend cooldown).
  **Continue with Google** (login + sign-up) uses the Firebase Google provider popup; new Google users land on a
  complete-profile screen asking name + phone only (no password, saved via `PUT /me/profile`), returning users with a
  complete profile go straight in. Log-in signs in with Firebase, then asks the backend
  `POST /auth/login-role` which role to open.
- **Honest limitations:** an email address is required to create an account and to log in; phone-only sign-up and
  phone-number log-in are not supported (the phone number is collected on the profile only). Email OTP needs a mail
  sender on hub-api (`RESEND_API_KEY` preferred, or `SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS`, optional `MAIL_FROM`);
  until one is set the request endpoint returns an honest 503 and the verify screen offers Verify later. Nothing is
  gated on verification yet. Password reset is still Firebase's emailed link.
- **Explore Demo** signs in anonymously with Firebase, sets `localStorage hub.demo=1`, and every request also sends
  `x-hub-demo: 1` and `x-hub-role: <role from the demo switcher>`, so the backend serves sandbox data only. The demo
  account chips on the login screen do the same for the picked role when the password is left empty. Demo gifts return
  a receipt directly and never open Paystack. Exiting demo or logging out clears the flag and signs out of Firebase.
- **Giving:** `POST /giving` either returns a receipt (demo) or `{ authorizationUrl, reference }` for a real gift. The
  app opens the Paystack authorisation in a popup and polls `GET /giving/status/:reference` every 3 seconds for up to
  3 minutes; the receipt screen shows only once the backend reports `status: "completed"`. If the popup is blocked,
  the error message carries the payment link. On timeout the message is "Payment not confirmed yet - check My Giving".

## Screens (36)

Auth and setup: landing, account type, sign up, verify email, log in, reset password, church profile, verify church, payout, funds and departments.
Member: find church, join, my churches, home (streaks, recap), services (+ detail), announcements, scan, give (ruler, dial pad, slide to give, receipt), my giving (+ receipt), notifications, accept invite, profile, monthly recap.
Church admin: dashboard, members (+ detail, join requests), services, manage service, attendance, follow-up alerts (+ outcome), more, invites and roles, announcement, settings, funds.
Treasurer: overview, records, approvals, reports, new record.
Hub super admin: verification queue, review church, churches.

## Demo mode

**Explore Demo** opens the app as a member with a role switcher (beside the phone on wide screens, a slim bar on small ones).
With a backend connected it is a sandbox: anonymous Firebase sign-in plus `x-hub-demo` / `x-hub-role` headers, and nothing
here is real data or a real payment. With no backend there is no data, so demo mode shows the empty states.
Turn it off with `VITE_ENABLE_DEMO=false`.

## What was and was not verified

Checked here: the whole project type-checks under `strict` (against stand-in React typings, because this machine had no network to install `@types/react`);
it bundles; and it was run in headless Chromium: landing, demo mode, all four roles and every tab, the Give flow (chips, ruler drag, dial pad, slide-to-give, receipt),
church sign-up through setup to the dashboard, individual sign-up through join, login with demo accounts, the route guard, notifications and the desktop layout. No runtime errors.

Also checked since: `npm install` (including the `firebase` web SDK) and `npm run build` with the real packages pass,
including a `VITE_BASE=/hub/` build where assets, favicon and hero image resolve under `/hub/`.

Not checked here: any live backend call (auth, demo sandbox, Paystack popup and status polling are wired to the contract
in `docs/API.md` but were not run against the deployed API from this checkout). Integration points that still need real
services: camera QR decoding on the Scan screen (the Scan button currently calls `attendance.checkIn` directly), and the
QR image for the projector (supplied by the backend as `qrDataUrl`).
