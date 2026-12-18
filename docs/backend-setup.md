# Hub backend setup

Backend first, UI later. This is everything Shay must create himself,
in order. No credentials are in the repo; secrets live in Firebase
Secret Manager (deployed) or `functions/.secret.local` (emulator).

## What already exists in the repo

- `firestore.rules`, `firestore.indexes.json`, `storage.rules`,
  `firebase.json` (rules, indexes, functions, emulator ports)
- `functions/` — TypeScript Cloud Functions (Node 20):
  Paystack giving + webhook, QR attendance, membership/invites,
  church verification, follow-up checks, ledger/expenses/reports,
  announcement push notifications
- `tools/seed-demo.mjs` — resettable demo church seed
- `functions/test/` — backend logic tests (`npm test` in `functions/`)

## 1. Create the Firebase project

1. Go to the Firebase console and create a project (e.g. `hub-app`).
   Google Analytics is optional.
2. Upgrade to the **Blaze (pay-as-you-go)** plan. Cloud Functions
   require it; the free quotas still apply and a degree demo should
   cost effectively nothing. Set a budget alert to be safe.
3. In the project, enable:
   - **Authentication** — sign-in methods: Phone (preferred per brief)
     and Email/Password. Phone auth needs the Blaze plan and, for
     testing, add test phone numbers under Authentication settings.
   - **Cloud Firestore** — production mode, pick a region close to
     users (e.g. `europe-west1`; the functions are pinned there).
   - **Cloud Functions** — enabled by first deploy.
   - **Storage** — default bucket, same region.
   - **Cloud Messaging** — enabled by default; needed later for the
     app's push notifications.
4. Register the Android/iOS apps later, when the Flutter UI starts
   (`flutterfire configure`). Not needed for backend work.

## 2. Install tools and log in

```bash
npm install -g firebase-tools
firebase login
cd hub
firebase use --add        # pick the project, alias it "default"
cd functions && npm install && npm test   # backend tests, no Firebase needed
```

## 3. Set the secrets

Create a **Paystack test account** (dashboard.paystack.com), then:

- Settings → API Keys & Webhooks: copy the **test secret key**
  (`sk_test_...`). Never commit it, never put it in the app.
- Create a **test subaccount** for a sample church (Subaccounts →
  create, with a test bank account) and note its code (`ACCT_...`).
  In production each church gets its own subaccount; the code is
  stored on the church document as `paystackSubaccountCode`.

```bash
firebase functions:secrets:set PAYSTACK_SECRET_KEY   # paste sk_test_...
firebase functions:secrets:set QR_TOKEN_SECRET       # any long random string
```

For the emulator instead, create `functions/.secret.local`
(gitignored):

```
PAYSTACK_SECRET_KEY=sk_test_...
QR_TOKEN_SECRET=local-dev-secret
```

## 4. Deploy rules, indexes and functions

```bash
firebase deploy --only firestore:rules,firestore:indexes,storage
firebase deploy --only functions
```

The webhook function URL is printed after deploy, shaped like
`https://europe-west1-<project>.cloudfunctions.net/paystackWebhook`
(or the `*.run.app` URL shown in the console). In the Paystack
dashboard (test mode), Settings → API Keys & Webhooks, set the
webhook URL to that address. Paystack test payments then flow:
`initialiseGiving` → checkout → webhook → server verification →
gift + ledger entry + receipt, recorded exactly once per reference.

## 5. Make yourself Hub super admin

Church verification checks a custom claim. After signing up once in
the app/emulator, set it with a one-off Admin SDK script or the
Firebase console shell:

```js
await admin.auth().setCustomUserClaims(uid, {superAdmin: true});
```

The user must sign out/in for the claim to appear in their token.

## 6. Run locally with the emulator

```bash
firebase emulators:start
# Auth 9099, Functions 5001, Firestore 8080, Storage 9199, UI 4000
```

Seed/reset the demo church against the emulator:

```bash
cd functions
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-hub \
  node ../tools/seed-demo.mjs --reset
```

The demo church lives under `demo/demo-church`, separate from real
`churches/`, with made-up members (including pending join requests
and two members who trigger follow-up), services, attendance, funds,
gifts and announcements. Re-run with `--reset` any time to restore
it. To seed a real project instead, set
`GOOGLE_APPLICATION_CREDENTIALS` to a service-account key kept
outside the repo and `GCLOUD_PROJECT` to the project id.

## 7. Verify the backend end to end (test mode)

1. Emulator UI: confirm `demo/demo-church` and its subcollections.
2. Call `checkFollowUpsNow` for a test church (or inspect the demo
   data): Segun (2 misses) and Halima (3 misses) should be flagged.
3. Paystack test checkout with card `4084 0840 8408 4081`, any future
   expiry/CVV: a gift, ledger entry and receipt appear once, even if
   the webhook is resent from the Paystack dashboard.
4. Try reading another church's gifts as a plain member in the
   emulator/rules playground: denied. Treasurer/admin: allowed.

## Notes

- Region: functions are pinned to `europe-west1` in
  `functions/src/index.ts`; keep Firestore/Storage in the same region.
- Scheduled follow-up check runs daily 06:00 (project timezone).
- Nothing here needs the Flutter app; UI work starts after this is
  deployed and verified.
