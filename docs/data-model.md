# Hub data model (Firestore draft)

Status: implemented backend (2026-12-18); UI still to come.
Every church-scoped document carries `churchId`, and security rules
deny any read or write where the caller's membership does not match.

## Collections

- `users/{uid}` — name, phone/email, consent flags, createdAt.
- `churches/{churchId}` — profile, verification status, Paystack
  subaccount code, follow-up settings (counted services, miss threshold).
- `churches/{churchId}/members/{uid}` — membership status
  (pending/approved), member details, departments, family links,
  baptism details, joinedAt.
- `churches/{churchId}/roles/{uid}` — role for this church only
  (general overseer, pastor, admin, treasurer, usher, group leader),
  grantedBy, grantedAt. Mirror into custom claims for rules checks,
  or read in rules via `get()`.
- `churches/{churchId}/invites/{inviteId}` — role offered, invited
  phone/email, single-use token hash, expiresAt, acceptedBy.
- `churches/{churchId}/services/{serviceId}` — date, topic, preacher,
  readings, classes, ushers on duty, countsTowardFollowUp.
- `churches/{churchId}/attendance/{serviceId}_{uid}` — method
  (qr/manual/offlineSync), markedBy, markedAt (check-in time, feeds
  the early-bird badge), syncedAt for offline marks.
- `churches/{churchId}/funds/{fundId}` — name, type
  (tithe/offering/project), target, progress.
- `churches/{churchId}/gifts/{giftId}` — member uid, fundId, amount,
  channel (paystack/cash), Paystack reference (unique), receipt number,
  status. Visible only to the giver and authorised finance staff.
- `churches/{churchId}/ledger/{entryId}` — money in/out per fund,
  description, receipt photo URL, enteredBy, approvedBy (second person),
  correctsEntryId when it is a correction. Approved entries immutable.
- `churches/{churchId}/announcements/{id}` — category, pinned, urgent,
  optional Give button with fundId, consent flag for personal news.
- `churches/{churchId}/followUps/{id}` — member uid, missed count,
  assigned leader, outcome, resolvedAt.
- `churches/{churchId}/memberAlerts/{id}` — personal alert for one
  member (type streakBroken, streakKind, previousStreak, missedWeek,
  title, body, status unread/read, pushSent). Written by functions
  only, readable only by that member; deterministic ids dedupe.
  Streaks/recap are computed on read by getMyStreaks /
  getMyMonthlyRecap, not stored (docs/engagement.md).
- `churches/{churchId}/auditLog/{id}` — actor, action, target, before/after
  summary, at. Written by Cloud Functions only.
- `demo/...` — same shape, separate namespace, resettable.

## Rules sketch

- A user reads only churches they are an approved member of.
- Giving records: readable by the giver, treasurer and church admin only.
  Never listable publicly, never visible to other members.
- Writes to gifts, ledger approvals, roles and audit log go through
  Cloud Functions, not direct client writes.
- Super admin can verify churches and nothing else by default.
