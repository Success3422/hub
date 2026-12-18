# Hub architecture

Status: design draft from the project brief, before implementation.

## Shape

- One Flutter app for members and church staff.
- Firebase Auth for accounts (phone preferred, email supported).
- Cloud Firestore for church-scoped data.
- Cloud Functions for anything that must not be trusted to the client:
  payment verification, receipt issuing, role invites, follow-up alerts,
  and bookkeeping approvals.
- Firebase Cloud Messaging for announcements and reminders.
- Paystack for giving, one subaccount per church, test mode for the degree demo.

## Trust boundaries

- The client never decides that a payment succeeded. A Cloud Function
  verifies the Paystack transaction server-side, records it once
  (idempotent on the Paystack reference), and issues the receipt.
- Roles are per church. A role in one church grants nothing in another.
  Role changes happen only through single-use, expiring invite links
  accepted by the invited person, and every change is audit-logged.
- Approved bookkeeping entries are immutable. Corrections are new
  entries that reference the original.
- Demo data lives in its own namespace, runs the same screens and logic,
  and can be reset without touching real churches.

## Attendance

- Each service gets a short-lived QR token generated server-side.
- Scanning checks the token expiry and, for real churches, location.
  The demo church skips the location check.
- Ushers can mark members manually. Offline marks queue on device and
  sync later; the server deduplicates on member + service.

## Follow-up

- A church chooses which recurring services count toward follow-up and
  how many consecutive misses raise an alert (for example 2).
- Alerts go to group leaders, who record the contact outcome.
