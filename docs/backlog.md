# Hub build backlog

Ordered to match the brief's build order. Each item is one GitHub issue
once the repo exists.

## 1. Interviews and requirements
- [ ] Interview 2-3 churches on registers, attendance, giving, announcements
- [ ] Confirm or revise the problem assumptions in the README
- [ ] Write user stories per role

## 2. Design
- [ ] Use case diagram and role matrix
- [ ] Firestore schema and security rules (see data-model.md)
- [ ] Screen wireframes: welcome, Explore Demo, church home, dashboard

## 3. Accounts, churches, membership
- [ ] Flutter project scaffold with Firebase (Auth, Firestore, FCM)
- [ ] Individual sign-up (phone preferred, email) with consent capture
- [ ] Church registration, proof upload, super-admin verification
- [ ] Church search, join request, admin approval
- [ ] Role invites: single-use expiring links, audit log

## 4. Attendance
- [ ] Service setup (recurring + one-off, counts-toward-follow-up flag)
- [ ] Server-generated QR token per service, expiry, location check
- [ ] Member scan flow, usher manual marking
- [ ] Offline queue with later sync and server deduplication
- [ ] Follow-up alerts after N consecutive misses, outcome recording

## 5. Donations and bookkeeping
- [ ] Paystack subaccount per church, test mode end to end
- [ ] Give flow with fund picker, server verification, idempotent receipt
- [ ] Treasurer: cash gifts, expenses with receipt photos, second approval
- [ ] Immutable ledger with correction entries, monthly reports
- [ ] Project fund progress and Give button on announcements

## 6. Communication and dashboard
- [ ] Announcements with categories, pinning, urgent push
- [ ] Church home page: leaders, today's service, preacher, ushers
- [ ] Services archive with readings and classes
- [ ] Dashboard: attendance, giving, member growth
- [ ] Prayer requests and event reminders

## 7. Demo mode, testing, report
- [ ] Explore Demo: seeded sample church, role switcher, reset
- [ ] Recorded fallback video of the full presentation flow
- [ ] Unit, integration and user acceptance tests
- [ ] Cross-church isolation test (no church sees another's records)
- [ ] Final report: results, limitations, future work
