# Hub engagement mechanics (streaks, recap, badges, alerts)

Backend contract for the member dashboard. Shay's direction: streaks
and the monthly recap sit on the app dashboard, not a separate
screen. The UI designs are still to come; everything below is live
in the backend and safe to build against.

## Rules in one place

- **Timezone:** Africa/Lagos for every week/month boundary.
- **Week:** Monday to Sunday.
- **Attendance streak:** a week counts if the member attended at
  least one counted service (`countsTowardFollowUp` not false)
  starting that week. The service start decides the week, not when
  an offline mark synced.
- **Giving streak:** a week counts if the member made at least one
  completed gift (Paystack or cash) that week.
- **Current week grace:** not having done it yet this week never
  breaks a streak. The streak counts the consecutive completed
  weeks before it and `atRisk` is true, so the dashboard can say
  "keep your streak going this Sunday". Once done, the current week
  is included in the count.
- **Broken:** the last completed week was missed after a run of done
  weeks, and the current week is not done yet. That is when the
  streak-broken alert fires, once per missed week. Missing further
  weeks does not re-alert; doing it this week restarts at 1.
- **Percentiles:** rank against approved members of the same church
  only, including members on zero. Ties share the best rank.
  `topPercent = ceil(rank / totalMembers * 100)`, so it is honest in
  small churches: in a 12-member church the best possible is
  "Top 9%", never "Top 1%". Computed server-side; no member ever
  receives another member's giving amount.
- **Badges:**
  - `earlyBird` "Early bird": at least 2 check-ins this month with a
    known `markedAt`, a majority at or before the service start.
  - `cheerfulGiver` "Cheerful giver": gave in every started week of
    the month, or made at least 4 gifts in the month.
  - `faithfulAttender` "Faithful attender": attended every counted
    service held this month (future services do not block it).
  - `streakKeeper` "Streak keeper": current attendance or giving
    streak is 4 weeks or more.

## `getMyStreaks({churchId})`

Callable, signed-in approved member, own data only. Errors:
`unauthenticated`, `invalid-argument` (missing churchId),
`permission-denied` (not an approved member).

```json
{
  "churchId": "abc123",
  "memberId": "uid-of-caller",
  "timezone": "Africa/Lagos",
  "weekStartsOn": "Monday",
  "attendance": {
    "currentStreak": 4,
    "longestStreak": 4,
    "thisWeekDone": false,
    "atRisk": true,
    "broken": false,
    "previousStreak": 0,
    "lastDoneWeek": "2026-12-07",
    "totalWeeks": 4,
    "currentWeek": "2026-12-14"
  },
  "giving": { "...": "same shape as attendance" },
  "generatedAt": "2026-12-18T11:12:00.000Z"
}
```

Week values are the Monday of that week, `YYYY-MM-DD` (Lagos).
`previousStreak` is non-zero only when `broken` is true: it is the
length of the run that just ended, for copy like "your 3-week streak
has been broken". `lastDoneWeek` is `null` if the member never did
it. Dashboard card suggestion: flame + `currentStreak` + "week
attendance streak", with `atRisk` showing the keep-it-going nudge
and `thisWeekDone` showing a tick for this week.

## `getMyMonthlyRecap({churchId, year?, month?})`

Callable, signed-in approved member, own data only. `year`/`month`
default to the current Lagos month; invalid values return
`invalid-argument`. Same auth errors as above.

```json
{
  "churchId": "abc123",
  "memberId": "uid-of-caller",
  "timezone": "Africa/Lagos",
  "year": 2026,
  "month": 12,
  "monthLabel": "December 2026",
  "servicesAttended": 2,
  "countedServicesHeld": 2,
  "giftsCount": 3,
  "giftsTotalKobo": 600000,
  "givingWeeks": 3,
  "attendance": {"rank": 1, "totalMembers": 10, "topPercent": 10},
  "giving": {"rank": 1, "totalMembers": 10, "topPercent": 10},
  "badges": [
    {"id": "earlyBird", "label": "Early bird", "earned": true},
    {"id": "cheerfulGiver", "label": "Cheerful giver", "earned": true},
    {"id": "faithfulAttender", "label": "Faithful attender", "earned": true},
    {"id": "streakKeeper", "label": "Streak keeper", "earned": true}
  ],
  "lines": [
    "You attended church 2 times this month",
    "Top 10% of members for attendance",
    "You gave ₦6,000 across 3 gifts this month",
    "Top 10% of givers this month",
    "Early bird",
    "Cheerful giver",
    "Faithful attender",
    "Streak keeper"
  ],
  "streaks": {
    "attendance": { "...": "same shape as getMyStreaks.attendance" },
    "giving": { "...": "same shape as getMyStreaks.giving" }
  },
  "generatedAt": "2026-12-18T11:12:00.000Z"
}
```

Notes for the frontend:

- `lines` is ready to render as-is, best first. Percentile lines
  appear only when the member did the thing and is in the top half;
  giving lines appear only if they gave. The raw `rank` /
  `totalMembers` / `topPercent` fields are always present if the UI
  wants its own copy.
- Money is integer kobo everywhere (`giftsTotalKobo`); divide by 100
  for naira. The ₦ figure inside `lines` is already formatted.
- `streaks` is included so the dashboard needs one call for both
  the streak card and the recap card. It always reflects *current*
  streaks, even when recapping a past month.

## Streak-broken alerts

`churches/{churchId}/memberAlerts/{alertId}` — written by functions
only, readable only by the member it belongs to (rules enforce
this). The member may update only `status` and `readAt` on their
own alert, to mark it read.

```json
{
  "churchId": "abc123",
  "memberId": "uid",
  "type": "streakBroken",
  "streakKind": "attendance",
  "previousStreak": 3,
  "missedWeek": "2026-12-07",
  "title": "Your streak has been broken",
  "body": "You missed church last week, ending a 3-week attendance streak. Start a new one this Sunday.",
  "status": "unread",
  "pushSent": false,
  "createdAt": "<Timestamp>",
  "readAt": null
}
```

Doc ids are deterministic
(`streakBroken_{memberId}_{streakKind}_{missedWeek}`), so an alert
exists at most once per missed week however often the sweep runs.

Triggers:

- **Production (free tier):** `POST /jobs/streak-breaks` on hub-api
  (Render), pinged every Monday 07:00 Africa/Lagos by a Muse
  schedule. Guarded by the `JOB_SECRET` Render env var, sent as the
  `x-job-secret` header (401 without/with a wrong secret, 503 if
  unset). Sweeps all verified churches, approved members only, same
  logic and alert doc ids as the Cloud Function below, so the two
  dedupe against each other. Returns
  `{churches, created, skipped, failed}`; re-running creates 0.
  The secret lives only in Render's env and in
  `~/.config/hub-job-secret` (chmod 600) on Shay's Muse machine for
  the Monday ping; it is never committed or sent in chat. Rotate by
  generating a new value, updating both places, and redeploying.
  Render free tier sleeping is fine: the ping wakes the service.
- `scheduledStreakBreakCheck`: every Monday 07:00 Africa/Lagos,
  across verified churches. Fallback only: Cloud Functions run in
  the emulator on the free plan, so until Blaze this fires only
  when the emulator runs; the hub-api job above is what actually
  runs in production.
- `checkStreakBreaksNow({churchId})`: callable for group leaders
  and admins. Returns `{created, alerts: [{memberId, streakKind,
  previousStreak, missedWeek}]}`.

Push: the existing notification pattern is topic-only and stores no
per-user FCM tokens, so today the alert doc is the delivery
mechanism and the dashboard should surface unread `memberAlerts`.
If the app later saves `fcmToken` or `fcmTokens` on the member or
`users/{uid}` doc, the sweep sends a push automatically and sets
`pushSent: true`; no backend change needed.

## Demo data

`tools/seed-demo.mjs` seeds six Sundays of history in
`demo/demo-church`, anchored to real Sundays so it behaves the same
whenever it runs:

- Adaeze (`demo-member`): 4-week attendance streak (at risk this
  week), giving streak including this week, early bird.
- Peter (`m10`): attended and gave 3 straight weeks, missed last
  Sunday, both streaks broken, with the two `memberAlerts` seeded.
- Segun (`m8`) missed 2 services, Halima (`m9`) missed 3, for
  follow-up alerts. Chidi (`m6`) always checks in late.

The callables operate on `churches/` only. Explore Demo reads the
`demo/` namespace directly; wiring demo role-switching to these
callables is a UI-phase decision.
