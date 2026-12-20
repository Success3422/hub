# Hub backend contract

The front end talks to the backend only through the `HubApi` interface in `src/api/index.ts`.
`src/api/http.ts` implements it over REST + JSON. Set `VITE_API_URL` to the API base URL (no trailing slash).
No cookies. Every request sends `Authorization: Bearer <Firebase ID token>` for the signed-in Firebase user
(project `hub-church-reecy`). In Explore Demo the user is anonymous and requests also send `x-hub-demo: 1` and
`x-hub-role: member|admin|treasurer|super` (the role picked in the demo switcher); the backend must serve sandbox
data only for those requests and never record a real payment.
Errors: respond with a non-2xx status and `{ "message": "human readable text" }`. The message is shown to the person in a toast.
All dates are ISO 8601 strings. All money is a number in naira.

Response and request shapes are the TypeScript types in `src/types.ts`. They are the source of truth.

| Method | Path | HubApi call | Notes |
|---|---|---|---|
| POST | `/auth/profile` | `auth.signUp` | called after Firebase `createUserWithEmailAndPassword`; body `{ name, phone, accountType, contactConsent }`, `accountType` is `church` or `individual`. Email is required; phone-only sign-up is not supported yet |
| POST | `/auth/email-otp/request` | `auth.resendCode` | bearer required; emails a 6-digit code (HMAC-hashed in Firestore `emailOtps/{uid}`, 10-min expiry, 60s resend cooldown). `503 {message}` when no mail sender is configured on hub-api (`RESEND_API_KEY` or `SMTP_*` env); never fakes a send. `{alreadyVerified:true}` when already verified |
| POST | `/auth/email-otp/verify` | `auth.verifyCode` | body `{code}`; max 5 attempts, `410` expired, `429` too many attempts; on success marks the Firebase user `emailVerified` via Admin SDK and sets `users/{uid}.emailVerified` |
| (Firebase) | `auth.signInWithGoogle` | Google provider popup (`signInWithPopup`), then `POST /auth/login-role` + `GET /session` for `profileComplete`/`name`/`phone`/`hasChurch`. Incomplete profile routes to complete-profile; complete + in a church goes straight in |
| PUT | `/me/profile` | `auth.completeProfile` | body `{name, phone, accountType}`; phone normalised loosely (NG `0803...` -> `+234803...`), 400 on invalid; returns `{name, phone, profileComplete:true, accountType, hasChurch, role}` |
| POST | `/auth/login-role` | `auth.login` | called after Firebase `signInWithEmailAndPassword` (email only, no phone log-in); body `{}`; returns `{ role }`. With an empty password and a demo role hint, the app starts the demo sandbox instead and does not call this |
| (Firebase) | `auth.requestReset` | `sendPasswordResetEmail`; the person sets the new password from the emailed link |
| (none) | `auth.resetPassword` | always throws "Use the reset link sent to your email to set a new password" |
| (Firebase) | `auth.logout` | Firebase `signOut` and clears the demo flag; no backend call |
| GET | `/session` | `session.bootstrap` | display name, current church (with `status`), unread count, `phone`, `phoneVerified`, `emailVerified`; called on every navigation |
| GET | `/churches?q=` | `churches.search` | verified churches only |
| GET | `/me/churches` | `churches.mine` | |
| POST | `/churches/join-requests` | `churches.requestJoin` | |
| POST | `/churches` | `churches.register` | JSON, or multipart when a logo is attached |
| POST | `/churches/current/verification` | `churches.uploadProof` | multipart, field `file` |
| GET | `/churches/current/verification` | `churches.verification` | `status`: `pending`, `verified`, `rejected` |
| POST | `/churches/current/payout` | `churches.connectPayout` | return the resolved `accountName` |
| PUT | `/churches/current/funds-departments` | `churches.saveFundsDepartments` | |
| GET / PUT | `/churches/current/settings` | `churches.settings` / `saveSettings` | includes `alertRule` |
| GET | `/member/home` | `member.home` | next service, notices, leaders, streaks, recap |
| GET | `/member/services?kind=upcoming\|past` | `member.services` | |
| GET | `/member/announcements` | `member.announcements` | |
| GET | `/member/notifications` | `member.notifications` | `action` is `recap`, `invite` or `home` |
| GET | `/member/recap` | `member.recap` | `null` until the monthly recap exists |
| GET / PUT | `/member/profile` | `member.profile` / `saveProfile` | |
| GET | `/member/invite` | `member.invite` | `null` when none waiting |
| POST | `/invites/:id/accept` | `member.acceptInvite` | returns `{ role }` |
| GET | `/attendance/current` | `attendance.current` | the service happening now or next |
| POST | `/attendance/verify-location` | `attendance.verifyLocation` | `{ lat, lng }` -> `{ ok }` |
| POST | `/attendance/check-in` | `attendance.checkIn` | returns the new `attendanceStreak` |
| GET | `/attendance/session` | `attendance.session` | polled every 5 s while open; `qrDataUrl` is an image the backend generates |
| POST | `/attendance/session/start` | `attendance.start` | |
| POST | `/attendance/walk-ins/:id/present` | `attendance.markPresent` | returns the new `count` |
| GET | `/giving/funds` | `giving.funds` | include `balance` and `target` for project funds |
| POST | `/giving` | `giving.give` | see "Payments" below |
| GET | `/giving/status/:reference` | `giving.give` (poll) | returns `{ status, receiptNo, givingStreak }`; `status: "completed"` ends the poll |
| GET | `/giving/history` | `giving.history` | only the signed-in member's own gifts |
| GET | `/admin/dashboard` | `admin.dashboard` | |
| GET | `/admin/members` | `admin.members` | never include giving |
| POST | `/admin/join-requests/:id` | `admin.decideRequest` | `{ approve }` |
| GET / POST | `/admin/services` | `admin.services` / `saveService` | |
| GET | `/admin/follow-ups` | `admin.followUps` | members who missed `alertRule` services in a row |
| POST | `/admin/follow-ups/:id/outcome` | `admin.recordOutcome` | |
| GET | `/admin/roles` | `admin.roles` | |
| POST | `/admin/invites` | `admin.sendInvite` | single-use link that expires |
| POST | `/admin/invites/:id/resend` | `admin.resendInvite` | |
| DELETE | `/admin/roles/:id` | `admin.removeRole` | |
| POST | `/admin/announcements` | `admin.publishAnnouncement` | |
| GET | `/admin/funds?period=` | `admin.fundsSummary` | income and expense slices plus fund balances |
| GET | `/finance/overview` | `finance.overview` | |
| GET / POST | `/finance/records` | `finance.records` / `addRecord` | POST is multipart (optional `receipt`) |
| GET | `/finance/expenses` | `finance.expenses` | `submittedByMe` must be true for the caller's own expenses |
| POST | `/finance/expenses/:id` | `finance.decideExpense` | the server must refuse approval by the submitter |
| GET | `/finance/report?period=&fund=` | `finance.report` | |
| POST | `/finance/report/export` | `finance.exportReport` | `{ period, fund, format }` |
| GET | `/platform/queue` | `platform.queue` | Hub super admin only |
| GET / POST | `/platform/submissions/:id` | `platform.submission` / `decide` | `{ approve, reason }`, reason required to reject |
| GET | `/platform/churches` | `platform.churches` | |

## Rules the UI assumes the backend enforces

- Giving is private: only the member and finance staff can read a member's gifts. `/admin/members` must not return giving.
- A second authorised person approves every expense. Approved records cannot be deleted, only corrected with a new entry.
- Streak rules: a week is Monday to Sunday in the church's time zone. The attendance streak counts weeks with at least one check-in to a service marked "counts for follow-up". The giving streak counts weeks with at least one successful gift. A week that ends with nothing resets the streak and creates a notification.
- Percentile ranks in the recap are computed per church, once a month, and only returned to the member. Giving rank is by consistency, never by amount. Hide ranks for churches under about 20 members.

## Payments

`POST /giving` is called when the person finishes the slide-to-give gesture.
For a real gift the backend returns `{ authorizationUrl, reference }`: the app opens the Paystack authorisation in a
popup (`window.open(url, 'paystack', 'width=480,height=720')`) and polls `GET /giving/status/:reference` every
3 seconds for up to 3 minutes. The receipt screen shows only when the status is `"completed"` (with `receiptNo` and
`givingStreak`); a `failed` / `cancelled` / `abandoned` status ends with an error, and a timeout tells the person
"Payment not confirmed yet - check My Giving". If the popup is blocked, the error message carries the payment link.
In demo mode `POST /giving` returns `{ receiptNo, givingStreak }` directly and no Paystack popup opens.
The UI does not mark a gift as done until payment is confirmed.
