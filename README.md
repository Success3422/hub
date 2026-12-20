# Hub

**Every member seen, every gift accounted for.**

Hub is a mobile church membership and donation management app. One app serves many churches: each church manages its members, attendance, donations and communication in its own private space, and individuals use one account to join one or more churches.

Degree project · Domain: Public Services

**Status: web app live at https://success3422.github.io/hub/** (GitHub Pages, free; fork kept at devshaydez/hub, https://devshaydez.github.io/hub/). Shay's frontend (36 screens, React + TypeScript in `web/`) is wired to the live backend: Firebase Auth (email/password, Google, anonymous demo), REST API on hub-api (Render free) implementing `web/docs/API.md`, Paystack test giving with webhook receipts, Explore Demo with role switcher over a per-visitor sandbox copy of the seeded demo church. Honest limits: sign-up needs email (verification by 6-digit email OTP once a mail sender key is set on hub-api, reset by email link), per-church Paystack subaccounts still need real settlement bank details, uploads store metadata until a Storage bucket exists, super admin needs a `superAdmin` custom claim (demo super works in demo). The backend is built and live
on free tiers: Firebase project `hub-church-reecy` (Firestore rules
and indexes deployed, Auth enabled, demo church seeded), TypeScript
Cloud Functions (Paystack giving with server-side verification,
signed QR attendance, membership and role invites, church
verification, follow-up alerts, immutable bookkeeping ledger,
announcement push, and engagement mechanics: weekly attendance and
giving streaks, monthly recap with percentiles and badges,
streak-broken alerts; see [docs/engagement.md](docs/engagement.md)),
a resettable demo-church seed, and 41 backend logic tests. Cloud
Functions run in the local emulator (Spark cannot deploy them); the
Paystack webhook runs on Render free at
https://hub-api-b2iv.onrender.com, and live test giving is proven
end to end in Paystack test mode (test card, receipt issued, ledger
entry written, duplicate webhook ignored). Setup and current state:
[docs/backend-setup.md](docs/backend-setup.md).

## Problem

Many churches rely on paper registers, spreadsheets and chat groups. This can cause lost records, unnoticed absences, donations that are hard to trace and announcements that miss people. These are working assumptions, to be confirmed through interviews with at least 2 or 3 churches.

## Aim and objectives

Develop a secure mobile app that improves how churches manage membership, attendance, donations and communication.

1. Investigate how selected churches currently handle these tasks.
2. Design a secure, role-based system that addresses the gaps found.
3. Build the app, including QR attendance and giving to each church's own account.
4. Test and evaluate it with real users.

## Users and roles

| User | What they do |
| --- | --- |
| Member | Joins churches, scans attendance, gives, reads announcements |
| Usher | Marks attendance for people without phones |
| Group leader | Follows up on absent members |
| Treasurer | Manages funds and giving reports |
| Pastor or church admin | Runs the church profile, approves members, sends announcements |
| Hub super admin | Verifies churches |

Roles are per church: a person can hold different roles in different churches. The person who registers a church becomes its first admin; other leaders are added by single-use, expiring invite links, and every role change is logged.

## How it works

**Church sign-up:** choose "Church", create the profile, upload proof of registration, wait for verification, connect a bank or mobile money account, then set up departments, funds and service times.

**Individual sign-up:** choose "Individual", create an account, search for a church, fill in member details, request to join, and wait for the church to approve.

**Attendance:** the church generates a QR code for each service. Members scan it in the app, the location is checked, and the dashboard updates. The code expires after the service. Ushers can mark people manually, and attendance can be recorded offline and synced later.

**Giving:** the member picks a church and fund, pays through Paystack, and receives a receipt. Money settles to that church's own Paystack subaccount. Hub's server verifies each payment, records it once and issues the receipt. Hub never publicly lists what members have or have not given.

## Features

- Member and family records, departments and baptism details
- QR attendance, manual marking and offline recording with later sync
- Tithes, offerings and project funds with receipts and progress tracking
- Announcements, event reminders and prayer requests
- Follow-up alerts after a number of missed services set by the church
- Dashboard for attendance, giving and member growth
- Church home page: leaders, today's service, who is preaching, ushers on duty, announcements
- Services archive with date, topic, preacher, Bible reading references, classes and ushers
- Bookkeeping: money in and out per fund, cash gifts and expenses with receipt photos, second-person approval, corrections by new entry only (approved records are never deleted)

## Security and privacy

Each church sees only its own data. A member's giving is visible only to that member and authorised finance staff. Hub collects consent at sign-up, follows the applicable data protection law, and logs every change to donation records. Card and mobile money credentials are handled by Paystack, not stored by Hub. Hub records spending but does not hold money or send payments.

## Tech stack

- **App:** React + TypeScript web app (`web/`, GitHub Pages); Flutter was the brief's plan
- **Backend:** Firebase (login, database, server functions, notifications)
- **Payments:** Paystack, built end to end and demonstrated in test mode
- **Method:** Agile, built in short cycles with user feedback

## Demo mode

An **Explore Demo** button on the welcome screen opens a sample church for presentations. It holds made-up members, attendance and giving records, has a role switcher (member, church admin, treasurer, Hub super admin), uses Paystack test mode so no real money moves, keeps its data apart from real churches, can be reset, and runs the same screens and logic as the real app.

## Build order

1. Interviews and requirements
2. Design: use cases, database and screens
3. Accounts, churches and membership
4. Attendance
5. Donations
6. Communication, alerts and dashboard
7. Testing, evaluation and report

## Testing and success measures

Unit, integration and user acceptance testing. Success means:

- A user can sign up, join a church, scan in and make a test donation without help.
- No church can access another church's records.
- Attendance takes less time than the churches' current method.
- Test users rate the app as easy to use.

## Scope

Churches only, using test payments. SMS or USSD access, a web admin portal, support for other organisations, payroll, tax and full accounting are future work.
