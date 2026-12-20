# Hub backend setup (free tier, no card)

Backend first, UI later. Everything here runs on free tiers: Firebase
Spark (no billing card), the local Firebase emulator for Cloud
Functions, Render's free web service for the public Paystack webhook,
and Paystack test mode. No credentials are in the repo.

## Current live state (verified 2026-12-18)

- Firebase project **`hub-church-reecy`** (Spark/free), owner account
  shyadez.dev@gmail.com. Firestore database in `europe-west1`,
  `firestore.rules` + 11 composite indexes deployed, demo church
  seeded under `demo/demo-church` (12 members, 8 services, 49
  attendance records, 21 gifts, 3 announcements, 2 streak alerts;
  six Sundays of history for streaks/recap, see docs/engagement.md).
- Auth is enabled (Email/Password, Phone, Google, Anonymous; phone
  SMS quota 10/day on the free plan) and verified via the Identity
  Toolkit API.
- Paystack account "Hub Church" exists in **test mode**; the test
  webhook points at the live Render API below. Live test giving is
  proven end to end: a ₦100 test transaction paid with Paystack's
  test card fired the webhook, which recorded the gift and an
  approved ledger entry in Firestore (receipt RCPT-7591390676), and
  a duplicate webhook did not double-record. Per-church subaccounts
  are not created yet: Paystack requires real settlement bank
  details even in test mode.
- Render free service **hub-api** is live at
  https://hub-api-b2iv.onrender.com (`/healthz` returns ok with
  `paystackConfigured` and `firestoreConfigured` both true), using
  service account `hub-api@hub-church-reecy.iam.gserviceaccount.com`.
- Cloud Functions (`functions/`, TypeScript) are **not deployed**:
  Spark cannot deploy them (that needs Blaze/billing). They run in
  the local emulator instead. Verified in the emulator: Auth +
  Functions start, `checkFollowUpsNow` flags absent members and does
  not duplicate open alerts, the Paystack webhook rejects unsigned
  payloads (401) and idempotent gift recording writes exactly one
  gift + one ledger entry per reference.
- The Firestore emulator needs Java, which is not installed on the
  dev machine, so emulator functions currently talk to the real
  (free) Firestore. Install a JDK to run the full suite offline.

## 1. Enable Authentication sign-in methods (Shay, console, free)

Auth could not be initialised through the API: the Identity Toolkit
Admin API returns `CONFIGURATION_NOT_FOUND`, and `initializeAuth`
requires billing (Identity Platform). The free path is one console
visit:

1. Open https://console.firebase.google.com/project/hub-church-reecy/authentication
   signed in as shyadez.dev@gmail.com.
2. Click **Get started**.
3. **Sign-in method** tab → enable **Email/Password**.
4. Enable **Phone**. Note: phone auth on Spark has a small daily SMS
   quota and may ask for a reCAPTCHA / test phone numbers; add test
   numbers under Authentication → Settings for development so no real
   SMS is sent. If Google blocks phone auth without billing, email
   still works and phone can be revisited later; record what the
   console says.
5. Tell Muse it is done; the config can then be read back and
   adjusted via the Admin API.

## 2. Run the backend locally (emulator)

```bash
cd hub
cd functions && npm install && npm test     # 41 logic tests
printf 'PAYSTACK_SECRET_KEY=sk_test_DUMMY\nQR_TOKEN_SECRET=dummy\n' > .secret.local
cd ..
firebase emulators:start --only auth,functions --project hub-church-reecy
# add firestore,storage once a JDK is installed
```

Seed/reset the demo church:

```bash
# against the real free project (needs Admin credentials outside repo)
GOOGLE_APPLICATION_CREDENTIALS=/path/to/creds.json \
  GCLOUD_PROJECT=hub-church-reecy node tools/seed-demo.mjs --reset
# or against the Firestore emulator once Java is available
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-hub \
  node tools/seed-demo.mjs --reset
```

## 3. Paystack test account (Shay, free, test mode only)

1. Create an account at https://dashboard.paystack.com (test mode is
   the default until the business is activated; do not activate).
2. Settings → API Keys & Webhooks: copy the **test secret key**
   (`sk_test_...`). Never commit it or paste it in chat; it goes
   straight into Render env vars (step 4) and `functions/.secret.local`
   for emulator work.
3. Subaccounts → create a **test subaccount** for a sample church and
   note its code (`ACCT_...`); store it on the church document as
   `paystackSubaccountCode`. Each real church later gets its own.
4. Test card for checkout: `4084 0840 8408 4081`, any future
   expiry/CVV. No real money moves in test mode.

## 4. Deploy the webhook API on Render free

`api/` is a small Node server (`GET /healthz`, `POST /paystack/webhook`)
with the same signature check, server-side verification and
idempotent recording as `functions/src/paystack.ts`. `render.yaml`
defines it as a free web service named `hub-api` (rootDir `api`).

1. Create a Firebase service account key: Firebase console →
   Project settings → Service accounts → Generate new private key.
   Keep the JSON file out of the repo and out of chat.
2. On Render: New → Blueprint (or Web Service from this repo), pick
   `render.yaml`. Free plan, no card.
3. Set env vars in the Render dashboard:
   - `PAYSTACK_SECRET_KEY` = the Paystack **test** secret key
   - `GOOGLE_APPLICATION_CREDENTIALS_JSON` = the full service-account
     JSON pasted as one value
4. Deploy, then check `https://hub-api-b2iv.onrender.com/healthz` returns
   `{"ok":true,...,"paystackConfigured":true,"firestoreConfigured":true}`.
   (Free services sleep when idle; first request after sleep is slow,
   which Paystack retries handle.)
5. In the Paystack dashboard (test mode), Settings → API Keys &
   Webhooks, set the webhook URL to
   `https://hub-api-b2iv.onrender.com/paystack/webhook`.

Without the env vars the server still boots and `/healthz` passes;
the webhook returns 503 with a clear message, and signature checking
is enforced as soon as `PAYSTACK_SECRET_KEY` is set.

## 5. Super admin claim

Church verification checks a `superAdmin: true` custom claim. After
Auth is enabled and Shay has signed up once, set it with a one-off
Admin SDK script; sign out/in to refresh the token.

## Notes

- Region: functions pinned to `europe-west1`; Firestore is there too.
- Scheduled checks: the streak-break sweep runs in production via
  hub-api `POST /jobs/streak-breaks` (guarded by the `JOB_SECRET`
  Render env var, `x-job-secret` header), pinged Mondays 07:00
  Africa/Lagos by a Muse schedule; see docs/engagement.md. The
  follow-up check (daily 06:00) and the scheduled streak function
  still only run when functions are deployed or the pubsub emulator
  is running; the callables `checkFollowUpsNow` /
  `checkStreakBreaksNow` cover the demo.
- If Blaze is ever added later, `firebase deploy --only functions`
  replaces the emulator + Render split with no code changes, and the
  Paystack webhook URL can point at the deployed function instead.
- Google sign-in API-key referrers (fixed 2026-12-20): the Firebase
  browser key is referrer-restricted, and the allowed list must
  include `https://hub-church-reecy.firebaseapp.com/*` and
  `https://hub-church-reecy.web.app/*` as well as
  `https://success3422.github.io/*`,
  `https://devshaydez.github.io/*` and localhost. The OAuth handler
  page lives on the firebaseapp.com origin and fetches the project
  config with that referrer; without it Google sign-in lands on
  "The requested action is invalid." Do not remove those referrers
  when tightening the key.
