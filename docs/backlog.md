# Hub build backlog

Ordered to match the brief's build order. Each item is one GitHub issue
once the repo exists.

## 1. Interviews and requirements
- [ ] Interview 2-3 churches on registers, attendance, giving, announcements
- [ ] Confirm or revise the problem assumptions in the README
- [ ] Write user stories per role

## 2. Design
- [ ] Use case diagram and role matrix
- [x] Firestore schema and security rules (see data-model.md; firestore.rules, storage.rules, firestore.indexes.json)
- [ ] Screen wireframes: welcome, Explore Demo, church home, dashboard

## 3. Accounts, churches, membership
- [ ] Flutter project scaffold with Firebase (Auth, Firestore, FCM) — UI later, backend first
- [x] Backend scaffold: firebase.json, Cloud Functions (TypeScript), emulator config, docs/backend-setup.md
- [ ] Individual sign-up (phone preferred, email) with consent capture
- [ ] Church registration, proof upload, super-admin verification
- [x] Backend: registerChurch + setChurchVerification functions, Storage rules for proof uploads
- [ ] Church search, join request, admin approval
- [x] Backend: join-request rules + decideJoinRequest function
- [ ] Role invites: single-use expiring links, audit log
- [x] Backend: createRoleInvite/acceptRoleInvite/setMemberRole functions, audit log writes

## 4. Attendance
- [ ] Service setup (recurring + one-off, counts-toward-follow-up flag)
- [ ] Server-generated QR token per service, expiry, location check
- [x] Backend: signed expiring QR tokens, scan validation with optional location check
- [ ] Member scan flow, usher manual marking
- [x] Backend: validateAttendanceScan + markAttendanceManually functions
- [ ] Offline queue with later sync and server deduplication
- [x] Backend: syncOfflineAttendance with deterministic-id deduplication
- [ ] Follow-up alerts after N consecutive misses, outcome recording
- [x] Backend: scheduled + callable follow-up check creating alerts (outcome UI later)

## 5. Donations and bookkeeping
- [ ] Paystack subaccount per church (blocked: needs real settlement bank details even in test mode)
- [x] Live test giving proven end to end 2026-12-18: ₦100 test transaction, webhook recorded gift + ledger entry, duplicate webhook ignored
- [x] Backend: initialiseGiving against church subaccount, webhook signature + server verification
- [x] Backend: Render free webhook API (api/ + render.yaml), emulator-verified follow-up + webhook signature/idempotency
- [x] Auth sign-in methods enabled in console 2026-12-18: Email/Password, Phone, Google, Anonymous (SMS quota 10/day free)
- [ ] Give flow with fund picker, server verification, idempotent receipt
- [x] Backend: idempotent gift recording (reference = doc id), receipt number, ledger entry
- [ ] Treasurer: cash gifts, expenses with receipt photos, second approval
- [x] Backend: recordCashGift, createExpense, decideExpense (second-person rule), receipt Storage rules
- [ ] Immutable ledger with correction entries, monthly reports
- [x] Backend: ledger write-denied in rules, createCorrectionEntry, monthlyReport aggregation
- [ ] Project fund progress and Give button on announcements

## 6. Communication and dashboard
- [ ] Announcements with categories, pinning, urgent push
- [x] Backend: announcement rules (pinned/urgent fields), FCM topic push for urgent announcements
- [x] Backend: engagement mechanics for the dashboard: weekly attendance/giving streaks (Mon-Sun, Africa/Lagos, current-week grace), monthly recap with honest percentiles and badges, streak-broken alerts (docs/engagement.md)
- [ ] Dashboard streak/recap card UI (waiting on Shay's UI designs)
- [ ] Church home page: leaders, today's service, preacher, ushers
- [ ] Services archive with readings and classes
- [ ] Dashboard: attendance, giving, member growth
- [ ] Prayer requests and event reminders

## 7. Demo mode, testing, report
- [ ] Explore Demo: seeded sample church, role switcher, reset
- [x] Backend: tools/seed-demo.mjs seeds/resets demo namespace (role switcher is UI, later)
- [ ] Recorded fallback video of the full presentation flow
- [ ] Unit, integration and user acceptance tests
- [x] Backend unit tests: functions/test/logic.test.mjs + engagement.test.mjs (41 tests, node --test)
- [ ] Cross-church isolation test (no church sees another's records)
- [ ] Final report: results, limitations, future work
