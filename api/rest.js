"use strict";
/**
 * Hub REST API (frontend contract: hub-web docs/API.md + src/types.ts).
 *
 * Mounted from server.js alongside the Paystack webhook, the streak
 * sweep job and /healthz, which keep their existing behaviour.
 *
 * Auth: the frontend signs in with Firebase Auth directly and sends
 * the Firebase ID token as `Authorization: Bearer <token>`. The
 * /auth/* credential endpoints therefore refuse with 400
 * {message: "Use Firebase Auth"} (logout is 204); POST
 * /auth/login-role derives the caller's role server-side and POST
 * /auth/profile upserts users/{uid}.
 *
 * Demo: header `x-hub-demo: 1` is honoured only for anonymous
 * Firebase users (403 otherwise). Each anonymous uid gets a private
 * copy of demo/demo-church at demoCopies/{uid}, copied lazily
 * (document + all subcollections) on first request, so demo writes
 * never touch the shared seed or real churches. Persona comes from
 * `x-hub-role`: member->demo-member, admin->demo-admin,
 * treasurer->demo-treasurer, super->demo-admin (+ platform access).
 *
 * Money: naira in the API, integer kobo in Firestore.
 * Deviations worth knowing:
 *  - POST /finance/report/export returns 200 {message, csv} (the
 *    frontend call is typed void; PDF is not generated, CSV is
 *    returned for both formats with a message saying so).
 *  - Payout connect stores the verified bank account on the church
 *    but does NOT create a Paystack subaccount: that needs real
 *    settlement details. Response carries subaccountCreated: false.
 *  - Uploads try Firebase Storage; when no bucket is configured the
 *    file metadata is stored with storageStatus "pending" and the
 *    response says stored: false. stored: true is never faked.
 */
const crypto = require("crypto");
const QRCode = require("qrcode");
const {computeStreak, weekKeyForMs, addWeeks, lagosDate} = require("./streaks");
const {
  CODE_TTL_MS, generateCode, hashCode, evaluateRequest, evaluateVerify,
  otpEmail, createMailer,
} = require("./email-otp");

const PAYSTACK_API = "https://api.paystack.co";
const ALLOWED_ORIGINS = [
  "https://success3422.github.io",
  "https://devshaydez.github.io",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];
const DEMO_PERSONAS = {
  member: "demo-member",
  admin: "demo-admin",
  treasurer: "demo-treasurer",
  super: "demo-admin",
};
const DEFAULT_FUNDS = [
  {name: "Tithe", type: "tithe"},
  {name: "Sunday Offering", type: "offering"},
  {name: "Building Project", type: "project"},
];
const INVITABLE_ROLES = [
  "usher", "groupLeader", "treasurer", "pastor", "churchAdmin",
  "generalOverseer",
];
const ROLE_LABELS = {
  churchAdmin: "Admin", pastor: "Pastor",
  generalOverseer: "General Overseer", treasurer: "Treasurer",
  usher: "Usher", groupLeader: "Group Leader", member: "Member",
};

// ---------- pure helpers (exported for tests) ----------

function isAllowedOrigin(origin) {
  return typeof origin === "string" && ALLOWED_ORIGINS.includes(origin);
}

/** Firestore role -> frontend Role. Super claim wins over church role. */
function mapRole(firestoreRole, isSuperAdmin) {
  if (isSuperAdmin) return "super";
  if (["churchAdmin", "pastor", "generalOverseer"].includes(firestoreRole)) {
    return "admin";
  }
  if (firestoreRole === "treasurer") return "treasurer";
  return "member";
}

/** x-hub-role header -> {role, memberId} demo persona, or null. */
function demoPersona(roleHeader) {
  const role = DEMO_PERSONAS[roleHeader] ? roleHeader : "member";
  return {role, memberId: DEMO_PERSONAS[role]};
}

/** computeStreak result -> frontend StreakSide (recent: 8 weeks). */
function streakSide(doneWeekKeys, nowMs) {
  const done = new Set(doneWeekKeys);
  const streak = computeStreak([...done], nowMs);
  const recent = [];
  for (let back = 7; back >= 0; back--) {
    recent.push(done.has(addWeeks(streak.currentWeek, -back)));
  }
  return {
    count: streak.currentStreak,
    best: streak.longestStreak,
    endedAt: null,
    recent,
    doneThisWeek: streak.thisWeekDone,
  };
}

/**
 * Recap percentile: topPercent = ceil(rank/total*100), ties share the
 * best rank. Hidden (null) below 20 approved members, per contract.
 */
function recapTopPct(scores, myScore, totalMembers) {
  if (!totalMembers || totalMembers < 20) return null;
  const rank = 1 + scores.filter((s) => s > myScore).length;
  return Math.ceil((rank / totalMembers) * 100);
}

/**
 * Expense decision rule: pending only, and the submitter can never
 * approve their own expense (second authorised person). Rejecting
 * your own submission is allowed (withdrawal).
 */
function expenseDecisionCheck(expense, deciderId, approve) {
  if (!expense) return {ok: false, status: 404, message: "Expense not found"};
  if (expense.status !== "pending") {
    return {ok: false, status: 409, message: "Expense already decided"};
  }
  if (approve && expense.enteredBy === deciderId) {
    return {
      ok: false, status: 403,
      message: "A second authorised person must approve this expense",
    };
  }
  return {ok: true};
}

/**
 * Admin member row. Built field-by-field so giving data can never
 * leak into /admin/members, whatever the member doc carries.
 */
function adminMemberRow(member, extra = {}) {
  return {
    id: member.id,
    name: member.name || "",
    summary: extra.summary || "",
    status: extra.status || "Active",
    phone: member.phone || "",
    department: (member.departments || [])[0] || "",
    baptism: member.baptised ? "Baptised" : "Not recorded",
    attendance: extra.attendance || "0/0",
  };
}

/** Giving amount (naira) -> {ok, amountKobo} or {ok:false,message}. */
function validateGiveAmount(amount) {
  const n = typeof amount === "string" ? Number(amount) : amount;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) {
    return {ok: false, message: "Amount must be more than zero"};
  }
  const amountKobo = Math.round(n * 100);
  if (amountKobo <= 0) {
    return {ok: false, message: "Amount must be more than zero"};
  }
  return {ok: true, amountKobo};
}

function distanceMeters(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Minimal multipart/form-data parser (no dependency): text fields
 * plus files as {filename, contentType, size, buffer}.
 */
function parseMultipart(buffer, contentType) {
  const fields = {};
  const files = {};
  const match = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType || "");
  if (!match) return {fields, files};
  const boundary = Buffer.from(`--${match[1] || match[2]}`);
  let start = buffer.indexOf(boundary);
  while (start !== -1) {
    start += boundary.length;
    if (buffer[start] === 45 && buffer[start + 1] === 45) break; // "--"
    if (buffer[start] === 13 && buffer[start + 1] === 10) start += 2;
    const headerEnd = buffer.indexOf("\r\n\r\n", start);
    if (headerEnd === -1) break;
    const headers = buffer.slice(start, headerEnd).toString("utf8");
    const bodyStart = headerEnd + 4;
    const next = buffer.indexOf(boundary, bodyStart);
    if (next === -1) break;
    // Body ends with CRLF before the boundary.
    const body = buffer.slice(bodyStart, Math.max(bodyStart, next - 2));
    const name = /name="([^"]+)"/.exec(headers)?.[1];
    const filename = /filename="([^"]*)"/.exec(headers)?.[1];
    if (name && filename) {
      files[name] = {
        filename,
        contentType: /content-type:\s*([^\r\n]+)/i.exec(headers)?.[1]?.trim() ||
          "application/octet-stream",
        size: body.length,
        buffer: Buffer.from(body),
      };
    } else if (name) {
      fields[name] = body.toString("utf8");
    }
    start = next;
  }
  return {fields, files};
}

function csvCell(value) {
  const s = String(value ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildCsv(rows) {
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

/** Period string -> {startMs, endMs} in Africa/Lagos (UTC+1, no DST). */
function periodRange(period, nowMs) {
  const {year, month} = lagosDate(nowMs);
  const lagosMonth = (y, m) => ({
    startMs: Date.UTC(y, m - 1, 1) - 3600e3,
    endMs: Date.UTC(y, m, 1) - 3600e3,
  });
  if (!period || ["month", "this-month", "monthly"].includes(period)) {
    return lagosMonth(year, month);
  }
  if (period === "last-month") return lagosMonth(year, month - 1);
  if (["year", "this-year", "yearly"].includes(period)) {
    return {
      startMs: Date.UTC(year, 0, 1) - 3600e3,
      endMs: Date.UTC(year + 1, 0, 1) - 3600e3,
    };
  }
  const ym = /^(\d{4})-(\d{2})$/.exec(period);
  if (ym) return lagosMonth(Number(ym[1]), Number(ym[2]));
  return {startMs: 0, endMs: Number.MAX_SAFE_INTEGER}; // "all" / unknown
}

// ---------- small utilities ----------

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => { throw new HttpError(status, message); };

function toMs(value) {
  if (value == null) return null;
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const t = Date.parse(value);
    return Number.isNaN(t) ? null : t;
  }
  if (value instanceof Date) return value.getTime();
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value._seconds === "number") return value._seconds * 1000;
  if (typeof value.seconds === "number") return value.seconds * 1000;
  return null;
}
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());
const naira = (kobo) => Math.round((kobo || 0)) / 100;
const asText = (v) => (Array.isArray(v) ? v.join(", ") : v || "");
const hashToken = (t) =>
  crypto.createHash("sha256").update(t).digest("hex");

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 10 * 1024 * 1024) {
        reject(new HttpError(413, "Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function parseBody(req) {
  const raw = await readBody(req);
  if (!raw.length) return {body: {}, files: {}};
  const type = req.headers["content-type"] || "";
  if (type.includes("multipart/form-data")) {
    const {fields, files} = parseMultipart(raw, type);
    return {body: fields, files};
  }
  try {
    return {body: JSON.parse(raw.toString("utf8")), files: {}};
  } catch {
    fail(400, "Invalid JSON body");
  }
}

/** Loose NG phone normalisation: 0803... / 234803... / +234 803... -> +234803... */
function normalizePhone(raw) {
  const digits = String(raw || "").replace(/[^0-9+]/g, "");
  let phone = digits;
  if (phone.startsWith("+234")) phone = "+234" + phone.slice(4).replace(/^0+/, "");
  else if (phone.startsWith("234") && phone.length === 13) phone = "+" + phone;
  else if (phone.startsWith("0") && phone.length === 11) phone = "+234" + phone.slice(1);
  return /^\+[1-9][0-9]{9,14}$/.test(phone) ? phone : null;
}

/** Profile is complete when we have a name and a usable phone number. */
function profileComplete(name, phone) {
  return Boolean(String(name || "").trim()) && Boolean(normalizePhone(phone));
}

// ---------- handler ----------

/**
 * @param {object} deps
 * @param {() => object|null} deps.getAdmin firebase-admin module (inited)
 * @param {() => object|null} deps.getDb Firestore instance
 * @param {string} deps.paystackSecret Paystack secret key (test mode)
 * @param {Function} [deps.fetchFn] fetch override (tests)
 * @param {object|null} [deps.mailer] email OTP mailer; undefined = build
 *   from env, null = no sender configured (OTP request returns 503)
 * @param {string} [deps.otpSecret] HMAC secret for stored code hashes
 * @param {Function} [deps.now] clock override (tests)
 */
function createRestHandler(deps) {
  const fetchFn = deps.fetchFn || fetch;
  const mailer = deps.mailer !== undefined ? deps.mailer
    : createMailer(process.env, {fetchFn});
  const otpSecret = deps.otpSecret || process.env.EMAIL_OTP_SECRET ||
    process.env.JOB_SECRET || "";
  const now = deps.now || Date.now;

  function sendJson(req, res, status, payload) {
    const headers = {"Content-Type": "application/json"};
    if (isAllowedOrigin(req.headers.origin)) {
      headers["Access-Control-Allow-Origin"] = req.headers.origin;
      headers["Vary"] = "Origin";
    }
    res.writeHead(status, headers);
    res.end(payload === undefined ? "" : JSON.stringify(payload));
  }

  function handleOptions(req, res) {
    const headers = {
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers":
        "Authorization, Content-Type, x-hub-demo, x-hub-role",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin",
    };
    if (isAllowedOrigin(req.headers.origin)) {
      headers["Access-Control-Allow-Origin"] = req.headers.origin;
    }
    res.writeHead(204, headers);
    res.end();
  }

  // ----- context -----

  async function ensureDemoCopy(db, uid) {
    const copyRef = db.collection("demoCopies").doc(uid);
    const existing = await copyRef.get();
    if (existing.exists && existing.data()?.copiedFromDemo) {
      return {ref: copyRef, data: existing.data()};
    }
    const sourceRef = db.collection("demo").doc("demo-church");
    const source = await sourceRef.get();
    if (!source.exists) fail(503, "Demo church is not seeded yet");
    const subcollections = await sourceRef.listCollections();
    let batch = db.batch();
    let ops = 0;
    const commitIfFull = async () => {
      if (ops >= 400) { await batch.commit(); batch = db.batch(); ops = 0; }
    };
    for (const sub of subcollections) {
      const snap = await sub.get();
      for (const doc of snap.docs) {
        batch.set(copyRef.collection(sub.id).doc(doc.id), doc.data());
        ops++;
        await commitIfFull();
      }
    }
    const data = {
      ...source.data(),
      copiedFromDemo: true,
      demoOwnerUid: uid,
      copiedAt: new Date(),
    };
    batch.set(copyRef, data);
    await batch.commit();
    return {ref: copyRef, data};
  }

  /** All real-church memberships for a uid (approved preferred). */
  async function scanMemberships(db, uid) {
    const churches = await db.collection("churches").get();
    const found = [];
    for (const church of churches.docs) {
      const member = await church.ref.collection("members").doc(uid).get();
      if (member.exists) {
        found.push({
          churchRef: church.ref, churchId: church.id,
          church: church.data(), member: member.data(),
        });
      }
    }
    found.sort((a, b) =>
      (b.member.status === "approved") - (a.member.status === "approved"));
    return found;
  }

  async function resolveContext(req, admin, db) {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) fail(401, "Sign in to continue");
    let decoded;
    try {
      decoded = await admin.auth().verifyIdToken(token);
    } catch {
      fail(401, "Your session has expired. Sign in again");
    }
    const uid = decoded.uid;
    const isSuper = decoded.superAdmin === true;
    const provider = decoded.firebase?.sign_in_provider;
    const wantsDemo = req.headers["x-hub-demo"] === "1";

    if (wantsDemo) {
      if (provider !== "anonymous") {
        fail(403, "Demo mode is only available to anonymous demo users");
      }
      const persona = demoPersona(req.headers["x-hub-role"]);
      const copy = await ensureDemoCopy(db, uid);
      const memberSnap = await copy.ref.collection("members")
        .doc(persona.memberId).get();
      return {
        uid, decoded, demo: true, role: persona.role,
        roles: ["member", "admin", "treasurer", "super"],
        memberId: persona.memberId,
        churchRef: copy.ref, churchId: "demo-church", church: copy.data,
        member: memberSnap.exists ? memberSnap.data() : null,
        membershipStatus: "approved", memberships: null, user: null,
      };
    }

    const userSnap = await db.collection("users").doc(uid).get();
    const user = userSnap.exists ? userSnap.data() : null;
    const memberships = await scanMemberships(db, uid);
    let current = null;
    if (user?.currentChurchId) {
      current = memberships.find((m) => m.churchId === user.currentChurchId);
    }
    current = current || memberships[0] || null;

    let role = mapRole(null, isSuper);
    let churchRole = null;
    if (current) {
      const roleSnap = await current.churchRef.collection("roles")
        .doc(uid).get();
      churchRole = roleSnap.exists ? roleSnap.data().role : null;
      role = mapRole(churchRole, isSuper);
    }
    // Every view this person may open: super admin keeps member and
    // church-admin access, church admins keep their member profile.
    const roles = ["member"];
    if (current?.member?.status === "approved" &&
        (isSuper || ["churchAdmin", "pastor", "generalOverseer"]
          .includes(churchRole))) roles.push("admin");
    if (current?.member?.status === "approved" &&
        churchRole === "treasurer") roles.push("treasurer");
    if (isSuper) roles.push("super");
    return {
      uid, decoded, demo: false, role, roles, memberId: uid,
      churchRef: current?.churchRef || null,
      churchId: current?.churchId || null,
      church: current?.church || null,
      member: current?.member || null,
      membershipStatus: current?.member?.status || null,
      memberships, user,
    };
  }

  // ----- guards -----

  function requireChurch(ctx) {
    if (!ctx.churchRef) fail(404, "You are not in a church yet");
  }
  function requireApproved(ctx) {
    requireChurch(ctx);
    if (ctx.membershipStatus === "pending") {
      fail(403, "Your membership is pending approval by the church");
    }
    if (ctx.membershipStatus !== "approved") {
      fail(403, "You are not an approved member of this church");
    }
  }
  function requireAdmin(ctx) {
    requireApproved(ctx);
    if (!["admin", "super"].includes(ctx.role)) {
      fail(403, "Church admin access required");
    }
  }
  function requireFinance(ctx) {
    requireApproved(ctx);
    if (!["treasurer", "admin", "super"].includes(ctx.role)) {
      fail(403, "Finance access required");
    }
  }
  function requireSuper(ctx) {
    if (ctx.role !== "super") fail(403, "Hub super admin access required");
  }

  // ----- data loaders / mappers -----

  async function loadCollection(ctx, name) {
    const snap = await ctx.churchRef.collection(name).get();
    return snap.docs.map((d) => ({id: d.id, ...d.data()}));
  }

  function churchSummary(id, church) {
    return {
      id,
      name: church.name || "",
      location: church.city || church.address ||
        (typeof church.location === "string" ? church.location : undefined),
      status: church.verificationStatus ||
        (church.verified ? "verified" : "pending"),
    };
  }

  function serviceOut(s) {
    return {
      id: s.id,
      startsAt: iso(toMs(s.startsAt)),
      title: s.title || "Sunday Service",
      topic: s.topic || "",
      preacher: s.preacher || "",
      readings: asText(s.readings),
      classes: asText(s.classes),
      ushers: asText(s.ushersOnDuty ?? s.ushers),
      countsForFollowUp: s.countsTowardFollowUp !== false,
    };
  }

  function announcementOut(a) {
    return {
      id: a.id, title: a.title || "", createdAt: iso(toMs(a.createdAt)),
      category: a.category || "General", pinned: a.pinned === true,
    };
  }

  function fundBalances(funds, ledger) {
    const balances = new Map(funds.map((f) => [f.id, 0]));
    for (const entry of ledger) {
      if (entry.status && entry.status !== "approved") continue;
      balances.set(entry.fundId,
        (balances.get(entry.fundId) || 0) + (entry.amountKobo || 0));
    }
    return funds.map((f) => {
      const out = {id: f.id, name: f.name, balance: naira(balances.get(f.id))};
      if (f.targetKobo) out.target = naira(f.targetKobo);
      return out;
    });
  }

  async function loadChurchData(ctx, names) {
    const entries = await Promise.all(
      names.map(async (n) => [n, await loadCollection(ctx, n)]));
    return Object.fromEntries(entries);
  }

  function attendanceWeekKeys(attendance, services, memberId, nowMs) {
    const byId = new Map(services.map((s) => [s.id, s]));
    const keys = [];
    for (const a of attendance) {
      if (a.memberId !== memberId) continue;
      const service = byId.get(a.serviceId);
      if (!service || service.countsTowardFollowUp === false) continue;
      const startsAt = toMs(service.startsAt);
      if (startsAt == null || startsAt > nowMs) continue;
      keys.push(weekKeyForMs(startsAt));
    }
    return keys;
  }

  function givingWeekKeys(gifts, memberId) {
    return gifts
      .filter((g) => g.memberId === memberId && g.status === "completed")
      .map((g) => toMs(g.createdAt))
      .filter((ms) => ms != null)
      .map(weekKeyForMs);
  }

  function streaksFor(data, memberId, nowMs) {
    return {
      attendance: streakSide(
        attendanceWeekKeys(data.attendance, data.services, memberId, nowMs),
        nowMs),
      giving: streakSide(givingWeekKeys(data.gifts, memberId), nowMs),
    };
  }

  function recapFor(data, memberId, nowMs) {
    const {year, month} = lagosDate(nowMs);
    const {startMs, endMs} = periodRange(
      `${year}-${String(month).padStart(2, "0")}`, nowMs);
    const monthLabel = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Lagos", month: "long", year: "numeric",
    }).format(new Date(nowMs));
    const counted = data.services.filter((s) =>
      s.countsTowardFollowUp !== false &&
      toMs(s.startsAt) >= startMs && toMs(s.startsAt) < endMs &&
      toMs(s.startsAt) <= nowMs);
    const countedIds = new Set(counted.map((s) => s.id));
    const serviceById = new Map(data.services.map((s) => [s.id, s]));
    const attendedBy = (id) => data.attendance.filter((a) =>
      a.memberId === id && countedIds.has(a.serviceId)).length;
    const myAttendance = data.attendance.filter((a) =>
      a.memberId === memberId && countedIds.has(a.serviceId));
    const giftsInMonth = (id) => data.gifts.filter((g) =>
      g.memberId === id && g.status === "completed" &&
      toMs(g.createdAt) >= startMs && toMs(g.createdAt) < endMs);
    const givingWeeks = (id) =>
      new Set(giftsInMonth(id).map((g) => weekKeyForMs(toMs(g.createdAt)))).size;
    const approved = data.members.filter((m) => m.status === "approved");
    const earlyBirdCount = myAttendance.filter((a) => {
      const markedAt = toMs(a.markedAt);
      const startsAt = toMs(serviceById.get(a.serviceId)?.startsAt);
      return markedAt != null && startsAt != null && markedAt <= startsAt;
    }).length;

    const badges = [];
    const knownMarks = myAttendance.filter((a) => toMs(a.markedAt) != null);
    if (knownMarks.length >= 2 && earlyBirdCount * 2 >= knownMarks.length) {
      badges.push("Early bird");
    }
    const startedWeeks = new Set(counted.map((s) =>
      weekKeyForMs(toMs(s.startsAt))));
    const myGivingWeeks = new Set(giftsInMonth(memberId)
      .map((g) => weekKeyForMs(toMs(g.createdAt))));
    if ((startedWeeks.size > 0 &&
        [...startedWeeks].every((w) => myGivingWeeks.has(w))) ||
        giftsInMonth(memberId).length >= 4) {
      badges.push("Cheerful giver");
    }
    if (counted.length > 0 && attendedBy(memberId) >= counted.length) {
      badges.push("Faithful attender");
    }
    const streaks = streaksFor(data, memberId, nowMs);
    if (streaks.attendance.count >= 4 || streaks.giving.count >= 4) {
      badges.push("Streak keeper");
    }

    return {
      month: monthLabel,
      attended: attendedBy(memberId),
      totalServices: counted.length,
      gifts: giftsInMonth(memberId).length,
      attendanceTopPct: recapTopPct(
        approved.map((m) => attendedBy(m.id)),
        attendedBy(memberId), approved.length),
      givingTopPct: recapTopPct(
        approved.map((m) => givingWeeks(m.id)),
        givingWeeks(memberId), approved.length),
      earlyBirdCount,
      badges,
    };
  }

  /** Consecutive most-recent counted services a member missed. */
  function missedStreak(data, memberId, nowMs) {
    const past = data.services
      .filter((s) => s.countsTowardFollowUp !== false &&
        toMs(s.startsAt) != null && toMs(s.startsAt) <= nowMs)
      .sort((a, b) => toMs(b.startsAt) - toMs(a.startsAt));
    const attended = new Set(data.attendance
      .filter((a) => a.memberId === memberId).map((a) => a.serviceId));
    let missed = 0;
    for (const service of past) {
      if (attended.has(service.id)) break;
      missed++;
    }
    return missed;
  }

  function currentOrNextService(services, nowMs) {
    const sorted = services
      .filter((s) => toMs(s.startsAt) != null)
      .sort((a, b) => toMs(a.startsAt) - toMs(b.startsAt));
    return sorted.find((s) => toMs(s.startsAt) >= nowMs - 3 * 3600e3) || null;
  }

  async function tryStoreFile(admin, churchId, kind, file) {
    try {
      const bucketName = process.env.FIREBASE_STORAGE_BUCKET;
      const bucket = bucketName
        ? admin.storage().bucket(bucketName)
        : admin.storage().bucket();
      const safe = file.filename.replace(/[^\w.\-]+/g, "_");
      const path = `uploads/${churchId}/${kind}/${Date.now()}-${safe}`;
      await bucket.file(path).save(file.buffer, {
        contentType: file.contentType, resumable: false,
      });
      return {stored: true, path};
    } catch {
      return {stored: false, path: null};
    }
  }

  async function syncFundsDepartments(ctx, funds, departments) {
    const existing = await loadCollection(ctx, "funds");
    const wanted = (funds || []).map((f) => String(f).trim()).filter(Boolean);
    const batch = ctx.churchRef.firestore.batch();
    for (const name of wanted) {
      if (!existing.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
        const type = /tithe/i.test(name) ? "tithe"
          : /offer/i.test(name) ? "offering" : "project";
        batch.set(ctx.churchRef.collection("funds").doc(), {
          churchId: ctx.churchId, name, type, targetKobo: null,
        });
      }
    }
    for (const fund of existing) {
      const keep = wanted.some(
        (n) => n.toLowerCase() === fund.name.toLowerCase());
      batch.update(ctx.churchRef.collection("funds").doc(fund.id),
        {active: keep});
    }
    const update = {};
    if (departments) update.departments = departments;
    if (Object.keys(update).length) batch.update(ctx.churchRef, update);
    await batch.commit();
  }

  // ----- route handlers -----

  async function myChurches(ctx, db) {
    if (ctx.demo) {
      const members = await loadCollection(ctx, "members");
      return [{
        church: churchSummary(ctx.churchId, ctx.church),
        membership: "approved",
        since: iso(toMs(ctx.member?.joinedAt)),
        memberCount: members.filter((m) => m.status === "approved").length,
      }];
    }
    const out = [];
    for (const m of ctx.memberships) {
      const members = await m.churchRef.collection("members").get();
      out.push({
        church: churchSummary(m.churchId, m.church),
        membership: m.member.status === "approved" ? "approved" : "pending",
        since: iso(toMs(m.member.joinedAt)),
        memberCount: members.docs
          .filter((d) => d.data().status === "approved").length,
      });
    }
    return out;
  }

  async function findInvite(ctx, db, inviteId) {
    const refs = ctx.churchRef ? [ctx.churchRef] : [];
    if (!ctx.demo) {
      for (const m of ctx.memberships) {
        if (!refs.includes(m.churchRef)) refs.push(m.churchRef);
      }
    }
    for (const ref of refs) {
      const snap = await ref.collection("invites").doc(inviteId).get();
      if (snap.exists) return {churchRef: ref, invite: snap.data()};
    }
    if (!ctx.demo) { // invite may be for a church not joined yet
      const churches = await db.collection("churches").get();
      for (const church of churches.docs) {
        if (refs.some((r) => r.id === church.id)) continue;
        const snap = await church.ref.collection("invites")
          .doc(inviteId).get();
        if (snap.exists) {
          return {churchRef: church.ref, invite: snap.data(),
            church: church.data()};
        }
      }
    }
    return null;
  }

  const routes = [];
  const route = (method, pattern, handler) =>
    routes.push({method, pattern, handler});

  // Auth: Firebase Auth is done by the frontend directly.
  route("POST", /^\/auth\/logout$/, async (c) => c.send(204));
  route("POST", /^\/auth\/login-role$/, async (c) => {
    c.send(200, {role: c.ctx.role, roles: c.ctx.roles});
  });
  route("POST", /^\/auth\/profile$/, async (c) => {
    const {name, phone, accountType, contactConsent} = c.body;
    const doc = {updatedAt: new Date()};
    if (name !== undefined) doc.name = name;
    if (phone !== undefined) doc.phone = phone;
    if (accountType !== undefined) doc.accountType = accountType;
    if (contactConsent !== undefined) doc.contactConsent = contactConsent;
    if (c.ctx.decoded.email) doc.email = c.ctx.decoded.email;
    const ref = c.db.collection("users").doc(c.ctx.uid);
    const existing = await ref.get();
    if (!existing.exists) doc.createdAt = new Date();
    await ref.set(doc, {merge: true});
    c.send(200, {message: "Profile saved"});
  });

  // Email OTP verification (Firebase Auth has no email-code flow).
  route("POST", /^\/auth\/email-otp\/request$/, async (c) => {
    if (c.ctx.demo) fail(403, "Demo accounts do not need verification");
    const email = c.ctx.decoded.email;
    if (!email) fail(400, "This account has no email address");
    if (c.ctx.decoded.email_verified || c.ctx.user?.emailVerified) {
      return c.send(200, {alreadyVerified: true});
    }
    if (!mailer || !otpSecret) {
      fail(503, "Email verification is not set up yet " +
        "(mail sender not configured). You can verify later");
    }
    const ref = c.db.collection("emailOtps").doc(c.ctx.uid);
    const existing = await ref.get();
    const gate = evaluateRequest(
      existing.exists ? existing.data() : null, now());
    if (!gate.ok) {
      return c.send(gate.status, {
        message: gate.message, retryAfterSeconds: gate.retryAfterSeconds});
    }
    const code = generateCode();
    try {
      await mailer.send(otpEmail(email, code));
    } catch (error) {
      console.error("Email OTP send failed", error.message);
      fail(502, "Could not send the verification email. Try again");
    }
    await ref.set({
      email,
      codeHash: hashCode(otpSecret, c.ctx.uid, email, code),
      expiresAt: now() + CODE_TTL_MS,
      attempts: 0,
      lastSentAt: now(),
      createdAt: new Date(),
    });
    c.send(200, {sent: true, expiresInSeconds: CODE_TTL_MS / 1000});
  });
  route("POST", /^\/auth\/email-otp\/verify$/, async (c) => {
    if (c.ctx.demo) fail(403, "Demo accounts do not need verification");
    const email = c.ctx.decoded.email;
    if (!email) fail(400, "This account has no email address");
    if (c.ctx.decoded.email_verified || c.ctx.user?.emailVerified) {
      return c.send(200, {verified: true, alreadyVerified: true});
    }
    const code = String(c.body.code || "").trim();
    if (!/^\d{6}$/.test(code)) {
      fail(400, "Enter the 6-digit code from your email");
    }
    if (!otpSecret) fail(503, "Email verification is not set up yet");
    const ref = c.db.collection("emailOtps").doc(c.ctx.uid);
    const snap = await ref.get();
    const record = snap.exists ? snap.data() : null;
    const verdict = evaluateVerify(
      record, hashCode(otpSecret, c.ctx.uid, email, code), now());
    if (!verdict.ok) {
      if (record && verdict.status === 400 && verdict.attemptsLeft !== undefined) {
        await ref.set({attempts: (record.attempts || 0) + 1}, {merge: true});
      }
      return c.send(verdict.status, {
        message: verdict.message, attemptsLeft: verdict.attemptsLeft});
    }
    await ref.delete();
    await c.admin.auth().updateUser(c.ctx.uid, {emailVerified: true});
    await c.db.collection("users").doc(c.ctx.uid).set({
      emailVerified: true, emailVerifiedAt: new Date(), updatedAt: new Date(),
    }, {merge: true});
    c.send(200, {verified: true});
  });

  route("GET", /^\/session$/, async (c) => {
    const ctx = c.ctx;
    let unread = 0;
    if (ctx.churchRef) {
      const alerts = await loadCollection(ctx, "memberAlerts");
      unread = alerts.filter((a) =>
        a.memberId === ctx.memberId && a.status === "unread").length;
    }
    c.send(200, {
      displayName: ctx.member?.name || ctx.user?.name ||
        ctx.decoded.name || "Member",
      church: ctx.churchRef
        ? churchSummary(ctx.churchId, ctx.church) : null,
      unreadNotifications: unread,
      phone: ctx.user?.phone || ctx.decoded.phone_number || "",
      email: ctx.user?.email || ctx.member?.email ||
        ctx.decoded.email || "",
      phoneVerified: Boolean(ctx.decoded.phone_number),
      emailVerified: Boolean(ctx.decoded.email_verified ||
        ctx.user?.emailVerified),
      name: ctx.user?.name || ctx.member?.name || ctx.decoded.name || "",
      accountType: ctx.user?.accountType || null,
      hasChurch: Boolean(ctx.churchRef),
      role: ctx.role, roles: ctx.roles,
      profileComplete: ctx.demo ? true : profileComplete(
        ctx.user?.name || ctx.member?.name || ctx.decoded.name,
        ctx.user?.phone || ctx.member?.phone || ctx.decoded.phone_number),
    });
  });

  route("GET", /^\/churches$/, async (c) => {
    const q = (c.url.searchParams.get("q") || "").toLowerCase();
    const matches = (s) => !q || s.name.toLowerCase().includes(q) ||
      (s.location || "").toLowerCase().includes(q);
    if (c.ctx.demo) {
      const summary = churchSummary(c.ctx.churchId, c.ctx.church);
      return c.send(200, matches(summary) ? [summary] : []);
    }
    const snap = await c.db.collection("churches")
      .where("verified", "==", true).get();
    c.send(200, snap.docs
      .map((d) => churchSummary(d.id, d.data())).filter(matches));
  });

  route("GET", /^\/me\/churches$/, async (c) => {
    c.send(200, await myChurches(c.ctx, c.db));
  });

  route("POST", /^\/churches\/join-requests$/, async (c) => {
    if (c.ctx.demo) fail(403, "You are already in the demo church");
    const {churchId, name, family, department} = c.body;
    if (!churchId) fail(400, "Choose a church to join");
    const churchRef = c.db.collection("churches").doc(churchId);
    const church = await churchRef.get();
    if (!church.exists) fail(404, "Church not found");
    const memberRef = churchRef.collection("members").doc(c.ctx.uid);
    const existing = await memberRef.get();
    if (existing.exists && existing.data().status === "approved") {
      fail(409, "You are already a member of this church");
    }
    await memberRef.set({
      churchId,
      name: name || c.ctx.user?.name || c.ctx.decoded.name || "",
      phone: c.ctx.user?.phone || c.ctx.decoded.phone_number || "",
      email: c.ctx.decoded.email || null,
      status: "pending",
      departments: department ? [department] : [],
      family: family || "",
      baptised: false,
      joinedAt: new Date(),
    }, {merge: true});
    await c.db.collection("users").doc(c.ctx.uid)
      .set({currentChurchId: churchId}, {merge: true});
    c.send(201, {message: "Join request sent"});
  });

  route("POST", /^\/churches$/, async (c) => {
    if (c.ctx.demo) fail(403, "Registering a church is not available in demo");
    const {name, denomination, branch, address} = c.body;
    if (!name) fail(400, "Church name is required");
    const churchRef = c.db.collection("churches").doc();
    const batch = c.db.batch();
    batch.set(churchRef, {
      name, denomination: denomination || "", branch: branch || "",
      address: address || "", city: branch || address || "",
      verified: false, verificationStatus: "pending",
      paystackSubaccountCode: null, followUpMissThreshold: 2,
      location: null, locationRadiusMeters: 300,
      departments: [], createdBy: c.ctx.uid, createdAt: new Date(),
    });
    batch.set(churchRef.collection("members").doc(c.ctx.uid), {
      churchId: churchRef.id,
      name: c.ctx.user?.name || c.ctx.decoded.name || "",
      phone: c.ctx.user?.phone || c.ctx.decoded.phone_number || "",
      email: c.ctx.decoded.email || null, status: "approved",
      departments: [], baptised: false, joinedAt: new Date(),
    });
    batch.set(churchRef.collection("roles").doc(c.ctx.uid), {
      role: "churchAdmin", grantedBy: c.ctx.uid, grantedAt: new Date(),
    });
    for (const fund of DEFAULT_FUNDS) {
      batch.set(churchRef.collection("funds").doc(), {
        churchId: churchRef.id, ...fund, targetKobo: null, active: true,
      });
    }
    await batch.commit();
    await c.db.collection("users").doc(c.ctx.uid)
      .set({currentChurchId: churchRef.id}, {merge: true});
    let logoStored = false;
    if (c.files.logo) {
      const result = await tryStoreFile(
        c.admin, churchRef.id, "logo", c.files.logo);
      logoStored = result.stored;
      await churchRef.update({
        logoFileName: c.files.logo.filename,
        logoStorageStatus: result.stored ? "stored" : "pending",
        logoStoragePath: result.path,
      });
    }
    c.send(201, {
      id: churchRef.id, churchId: churchRef.id, status: "pending",
      logoStored,
    });
  });

  route("GET", /^\/churches\/current\/verification$/, async (c) => {
    requireChurch(c.ctx);
    c.send(200, {
      status: c.ctx.church.verificationStatus ||
        (c.ctx.church.verified ? "verified" : "pending"),
      fileName: c.ctx.church.proofFileName || null,
      reason: c.ctx.church.verificationReason || null,
    });
  });

  route("POST", /^\/churches\/current\/verification$/, async (c) => {
    requireAdmin(c.ctx);
    const file = c.files.file;
    if (!file) fail(400, "Attach the proof document");
    const result = await tryStoreFile(c.admin, c.ctx.churchId, "proof", file);
    await c.ctx.churchRef.update({
      proofFileName: file.filename,
      proofStorageStatus: result.stored ? "stored" : "pending",
      proofStoragePath: result.path,
      proofUploadedAt: new Date(),
    });
    c.send(200, {
      fileName: file.filename, stored: result.stored,
      message: result.stored ? "Proof uploaded"
        : "Proof recorded; file storage is pending",
    });
  });

  route("POST", /^\/churches\/current\/payout$/, async (c) => {
    requireAdmin(c.ctx);
    const {kind, provider, accountNumber} = c.body;
    if (!provider || !accountNumber) {
      fail(400, "Bank and account number are required");
    }
    let accountName;
    let bankCode = null;
    if (c.ctx.demo) {
      accountName = "Grace Community Church (Demo)";
    } else {
      if (kind === "mobile") {
        fail(422, "Could not verify account: mobile money payout " +
          "is not supported yet");
      }
      if (!deps.paystackSecret) fail(503, "Payments are not configured");
      const headers = {Authorization: `Bearer ${deps.paystackSecret}`};
      if (/^\d+$/.test(String(provider))) {
        bankCode = String(provider);
      } else {
        const banksRes = await fetchFn(
          `${PAYSTACK_API}/bank?country=nigeria`, {headers});
        const banks = await banksRes.json().catch(() => ({}));
        const wanted = String(provider).toLowerCase();
        const bank = (banks.data || []).find((b) =>
          b.name.toLowerCase() === wanted ||
          b.name.toLowerCase().includes(wanted) ||
          wanted.includes(b.name.toLowerCase()));
        bankCode = bank?.code || null;
      }
      if (!bankCode) {
        fail(422, "Could not verify account: bank not recognised");
      }
      const resolveRes = await fetchFn(
        `${PAYSTACK_API}/bank/resolve?account_number=` +
        `${encodeURIComponent(accountNumber)}&bank_code=` +
        `${encodeURIComponent(bankCode)}`, {headers});
      const resolved = await resolveRes.json().catch(() => ({}));
      if (!resolveRes.ok || !resolved.status ||
          !resolved.data?.account_name) {
        fail(422, "Could not verify account. Check the account " +
          "number and bank, then try again");
      }
      accountName = resolved.data.account_name;
    }
    // Stored for settlement setup; a Paystack subaccount is NOT
    // created here because that needs real settlement details.
    await c.ctx.churchRef.update({
      payout: {
        kind: kind || "bank", provider, bankCode, accountNumber,
        accountName, subaccountCode: null,
        subaccountStatus: "pending-real-settlement",
        connectedAt: new Date(),
      },
    });
    c.send(200, {accountName, subaccountCreated: false});
  });

  route("PUT", /^\/churches\/current\/funds-departments$/, async (c) => {
    requireAdmin(c.ctx);
    await syncFundsDepartments(c.ctx, c.body.funds, c.body.departments);
    c.send(204);
  });

  route("GET", /^\/churches\/current\/settings$/, async (c) => {
    requireChurch(c.ctx);
    const funds = await loadCollection(c.ctx, "funds");
    let departments = c.ctx.church.departments;
    if (!departments?.length) {
      const members = await loadCollection(c.ctx, "members");
      departments = [...new Set(
        members.flatMap((m) => m.departments || []))];
    }
    c.send(200, {
      name: c.ctx.church.name || "",
      denomination: c.ctx.church.denomination || "",
      funds: funds.filter((f) => f.active !== false).map((f) => f.name),
      departments,
      alertRule: c.ctx.church.followUpMissThreshold || 2,
    });
  });

  route("PUT", /^\/churches\/current\/settings$/, async (c) => {
    requireAdmin(c.ctx);
    const {name, denomination, funds, departments, alertRule} = c.body;
    const update = {};
    if (name) update.name = name;
    if (denomination !== undefined) update.denomination = denomination;
    if (alertRule !== undefined) {
      const rule = Number(alertRule);
      if (!Number.isInteger(rule) || rule < 1) {
        fail(400, "Alert rule must be a whole number of services");
      }
      update.followUpMissThreshold = rule;
    }
    if (Object.keys(update).length) await c.ctx.churchRef.update(update);
    if (funds || departments) {
      await syncFundsDepartments(c.ctx, funds, departments);
    }
    c.send(204);
  });

  // ----- member -----

  route("GET", /^\/member\/home$/, async (c) => {
    requireApproved(c.ctx);
    const now = Date.now();
    const data = await loadChurchData(c.ctx,
      ["services", "announcements", "roles", "members", "attendance",
        "gifts"]);
    const memberById = new Map(data.members.map((m) => [m.id, m]));
    const leaders = data.roles
      .filter((r) => r.role && r.role !== "member")
      .map((r) => ({
        id: r.id, name: memberById.get(r.id)?.name || "",
        title: ROLE_LABELS[r.role] || r.role,
      }))
      .filter((l) => l.name);
    const next = data.services
      .filter((s) => toMs(s.startsAt) >= now - 3 * 3600e3)
      .sort((a, b) => toMs(a.startsAt) - toMs(b.startsAt))[0];
    const notices = [...data.announcements]
      .sort((a, b) => (b.pinned === true) - (a.pinned === true) ||
        toMs(b.createdAt) - toMs(a.createdAt))
      .slice(0, 5).map(announcementOut);
    c.send(200, {
      firstName: (c.ctx.member?.name || "").split(" ")[0] || "Member",
      nextService: next ? serviceOut(next) : null,
      notices, leaders,
      streaks: streaksFor(data, c.ctx.memberId, now),
      recap: recapFor(data, c.ctx.memberId, now),
    });
  });

  route("GET", /^\/member\/services$/, async (c) => {
    requireApproved(c.ctx);
    const kind = c.url.searchParams.get("kind") || "upcoming";
    const now = Date.now();
    const services = await loadCollection(c.ctx, "services");
    const filtered = services.filter((s) => kind === "past"
      ? toMs(s.startsAt) < now : toMs(s.startsAt) >= now - 3 * 3600e3);
    filtered.sort((a, b) => kind === "past"
      ? toMs(b.startsAt) - toMs(a.startsAt)
      : toMs(a.startsAt) - toMs(b.startsAt));
    c.send(200, filtered.map(serviceOut));
  });

  route("GET", /^\/member\/announcements$/, async (c) => {
    requireApproved(c.ctx);
    const announcements = await loadCollection(c.ctx, "announcements");
    announcements.sort((a, b) => (b.pinned === true) - (a.pinned === true) ||
      toMs(b.createdAt) - toMs(a.createdAt));
    c.send(200, announcements.map(announcementOut));
  });

  route("GET", /^\/member\/notifications$/, async (c) => {
    requireApproved(c.ctx);
    const [alerts, announcements] = await Promise.all([
      loadCollection(c.ctx, "memberAlerts"),
      loadCollection(c.ctx, "announcements"),
    ]);
    const items = [
      ...alerts.filter((a) => a.memberId === c.ctx.memberId).map((a) => ({
        id: a.id, title: a.title || "Notification",
        createdAt: iso(toMs(a.createdAt)), tone: "w",
        badge: "Streak", action: "home",
      })),
      ...announcements.map((a) => ({
        id: a.id, title: a.title || "Announcement",
        createdAt: iso(toMs(a.createdAt)),
        tone: a.urgent ? "e" : "ok",
        badge: a.category || "Notice", action: "home",
      })),
    ];
    items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    c.send(200, items);
  });

  route("GET", /^\/member\/recap$/, async (c) => {
    requireApproved(c.ctx);
    const data = await loadChurchData(c.ctx,
      ["services", "members", "attendance", "gifts"]);
    c.send(200, recapFor(data, c.ctx.memberId, Date.now()));
  });

  route("GET", /^\/member\/profile$/, async (c) => {
    c.send(200, {
      name: c.ctx.member?.name || c.ctx.user?.name ||
        c.ctx.decoded.name || "",
      phone: c.ctx.member?.phone || c.ctx.user?.phone ||
        c.ctx.decoded.phone_number || "",
      email: c.ctx.member?.email || c.ctx.user?.email ||
        c.ctx.decoded.email || "",
      churches: await myChurches(c.ctx, c.db),
      phoneVerified: Boolean(c.ctx.decoded.phone_number),
      emailVerified: Boolean(c.ctx.decoded.email_verified ||
        c.ctx.user?.emailVerified),
      contactConsent: c.ctx.user?.contactConsent ?? false,
      givingReminders: c.ctx.user?.givingReminders ?? true,
    });
  });

  route("PUT", /^\/member\/profile$/, async (c) => {
    const update = {updatedAt: new Date()};
    if (c.body.contactConsent !== undefined) {
      update.contactConsent = c.body.contactConsent;
    }
    if (c.body.givingReminders !== undefined) {
      update.givingReminders = c.body.givingReminders;
    }
    if (c.body.name !== undefined) update.name = c.body.name;
    if (c.body.phone !== undefined) update.phone = c.body.phone;
    await c.db.collection("users").doc(c.ctx.uid)
      .set(update, {merge: true});
    c.send(204);
  });

  // Complete-profile (Google sign-in): name + phone only, no password.
  route("PUT", /^\/me\/profile$/, async (c) => {
    const name = String(c.body.name || "").trim();
    const phone = normalizePhone(c.body.phone);
    if (!name) fail(400, "Add your name");
    if (!phone) fail(400, "Add a valid phone number, e.g. 0803 000 0000");
    if (c.ctx.demo) {
      // Demo: update only this visitor's sandbox member record.
      await c.ctx.churchRef.collection("members").doc(c.ctx.memberId)
        .set({name, phone, updatedAt: new Date()}, {merge: true});
      return c.send(200, {name, phone, profileComplete: true,
        accountType: null, hasChurch: true, role: c.ctx.role, roles: c.ctx.roles});
    }
    const doc = {name, phone, updatedAt: new Date()};
    if (["church", "individual"].includes(c.body.accountType)) {
      doc.accountType = c.body.accountType;
    }
    if (c.body.contactConsent !== undefined) {
      doc.contactConsent = c.body.contactConsent;
    }
    if (c.ctx.decoded.email) doc.email = c.ctx.decoded.email;
    const ref = c.db.collection("users").doc(c.ctx.uid);
    const existing = await ref.get();
    if (!existing.exists) doc.createdAt = new Date();
    await ref.set(doc, {merge: true});
    // Keep every church member record in step, so admins and follow-up
    // lists show the updated name and phone, not the joining values.
    for (const m of c.ctx.memberships || []) {
      await m.churchRef.collection("members").doc(c.ctx.uid)
        .set({name, phone, updatedAt: new Date()}, {merge: true});
    }
    c.send(200, {
      name, phone, profileComplete: true,
      accountType: doc.accountType || c.ctx.user?.accountType || null,
      hasChurch: Boolean(c.ctx.churchRef), role: c.ctx.role, roles: c.ctx.roles,
    });
  });

  route("GET", /^\/member\/invite$/, async (c) => {
    if (c.ctx.demo) return c.send(200, null);
    const contacts = [c.ctx.decoded.email, c.ctx.user?.phone,
      c.ctx.decoded.phone_number].filter(Boolean);
    const churches = await c.db.collection("churches").get();
    for (const church of churches.docs) {
      const invites = await church.ref.collection("invites").get();
      for (const doc of invites.docs) {
        const invite = doc.data();
        if (invite.acceptedBy) continue;
        if (!contacts.includes(invite.invitedContact)) continue;
        const expires = toMs(invite.expiresAt);
        if (expires && expires < Date.now()) continue;
        return c.send(200, {
          id: doc.id, church: church.data().name || "",
          role: ROLE_LABELS[invite.role] || invite.role,
          sentBy: invite.sentByName || invite.invitedBy || "",
          expiresInDays: expires
            ? Math.max(0, Math.ceil((expires - Date.now()) / 86400e3)) : 7,
        });
      }
    }
    c.send(200, null);
  });

  route("POST", /^\/invites\/([^/]+)\/accept$/, async (c) => {
    if (c.ctx.demo) fail(404, "Invite not found");
    const found = await findInvite(c.ctx, c.db, c.params[0]);
    if (!found) fail(404, "Invite not found");
    const {churchRef, invite} = found;
    if (invite.acceptedBy) fail(409, "This invite has already been used");
    const expires = toMs(invite.expiresAt);
    if (expires && expires < Date.now()) fail(410, "This invite has expired");
    const memberRef = churchRef.collection("members").doc(c.ctx.uid);
    const member = await memberRef.get();
    const batch = c.db.batch();
    if (!member.exists) {
      batch.set(memberRef, {
        churchId: churchRef.id,
        name: c.ctx.user?.name || c.ctx.decoded.name || "",
        phone: c.ctx.user?.phone || c.ctx.decoded.phone_number || "",
        email: c.ctx.decoded.email || null, status: "approved",
        departments: [], baptised: false, joinedAt: new Date(),
      });
    } else if (member.data().status !== "approved") {
      batch.update(memberRef, {status: "approved"});
    }
    batch.set(churchRef.collection("roles").doc(c.ctx.uid), {
      role: invite.role, grantedBy: invite.invitedBy || "invite",
      grantedAt: new Date(),
    });
    batch.update(churchRef.collection("invites").doc(c.params[0]), {
      acceptedBy: c.ctx.uid, acceptedAt: new Date(),
    });
    await batch.commit();
    await c.db.collection("users").doc(c.ctx.uid)
      .set({currentChurchId: churchRef.id}, {merge: true});
    c.send(200, {role: mapRole(invite.role, c.ctx.role === "super")});
  });

  // ----- attendance -----

  route("GET", /^\/attendance\/current$/, async (c) => {
    requireApproved(c.ctx);
    const services = await loadCollection(c.ctx, "services");
    const service = currentOrNextService(services, Date.now());
    c.send(200, service ? serviceOut(service) : null);
  });

  route("POST", /^\/attendance\/verify-location$/, async (c) => {
    requireApproved(c.ctx);
    if (c.ctx.demo) return c.send(200, {ok: true});
    const location = c.ctx.church.location;
    if (!location || typeof location.lat !== "number") {
      return c.send(200, {ok: false});
    }
    const {lat, lng} = c.body;
    if (typeof lat !== "number" || typeof lng !== "number") {
      fail(400, "Location is required");
    }
    const radius = c.ctx.church.locationRadiusMeters || 300;
    c.send(200, {ok: distanceMeters({lat, lng}, location) <= radius});
  });

  route("POST", /^\/attendance\/check-in$/, async (c) => {
    requireApproved(c.ctx);
    const now = Date.now();
    const data = await loadChurchData(c.ctx,
      ["services", "attendance", "gifts"]);
    const service = c.body.serviceId
      ? data.services.find((s) => s.id === c.body.serviceId)
      : currentOrNextService(data.services, now);
    if (!service) fail(404, "No service to check in to");
    await c.ctx.churchRef.collection("attendance")
      .doc(`${service.id}_${c.ctx.memberId}`).set({
        churchId: c.ctx.churchId, serviceId: service.id,
        memberId: c.ctx.memberId, method: "qr",
        markedBy: c.ctx.memberId, markedAt: new Date(now),
      }, {merge: true});
    data.attendance.push({serviceId: service.id, memberId: c.ctx.memberId});
    const streak = streakSide(attendanceWeekKeys(
      data.attendance, data.services, c.ctx.memberId, now), now);
    c.send(200, {attendanceStreak: streak.count});
  });

  async function attendanceSessionOut(c) {
    const now = Date.now();
    const data = await loadChurchData(c.ctx,
      ["services", "attendance", "members", "walkIns",
        "attendanceSessions"]);
    const session = data.attendanceSessions.find((s) => s.id === "current");
    const service = (session?.serviceId &&
      data.services.find((s) => s.id === session.serviceId)) ||
      currentOrNextService(data.services, now);
    const open = session?.open === true && Boolean(service);
    const count = service ? data.attendance
      .filter((a) => a.serviceId === service.id).length : 0;
    let qrDataUrl = null;
    if (open) {
      qrDataUrl = await QRCode.toDataURL(JSON.stringify({
        serviceId: service.id, churchId: c.ctx.churchId,
        exp: now + 5 * 60 * 1000,
      }));
    }
    return {
      serviceId: service?.id || null,
      title: service?.title || "Sunday Service",
      startsAt: service ? iso(toMs(service.startsAt)) : null,
      open, count,
      total: data.members.filter((m) => m.status === "approved").length,
      qrDataUrl,
      walkIns: data.walkIns.filter((w) => !w.present).map((w) => ({
        id: w.id, name: w.name || "", note: w.note || "",
      })),
    };
  }

  route("GET", /^\/attendance\/session$/, async (c) => {
    requireAdmin(c.ctx);
    c.send(200, await attendanceSessionOut(c));
  });

  route("POST", /^\/attendance\/session\/start$/, async (c) => {
    requireAdmin(c.ctx);
    const services = await loadCollection(c.ctx, "services");
    const service = currentOrNextService(services, Date.now());
    if (!service) fail(404, "No service to start");
    await c.ctx.churchRef.collection("attendanceSessions").doc("current")
      .set({
        serviceId: service.id, open: true, startedAt: new Date(),
        startedBy: c.ctx.memberId,
      });
    c.send(200, await attendanceSessionOut(c));
  });

  route("POST", /^\/attendance\/walk-ins\/([^/]+)\/present$/, async (c) => {
    requireAdmin(c.ctx);
    const id = c.params[0];
    const services = await loadCollection(c.ctx, "services");
    const sessionSnap = await c.ctx.churchRef
      .collection("attendanceSessions").doc("current").get();
    const service = (sessionSnap.exists &&
      services.find((s) => s.id === sessionSnap.data().serviceId)) ||
      currentOrNextService(services, Date.now());
    if (!service) fail(404, "No service in progress");
    const walkInRef = c.ctx.churchRef.collection("walkIns").doc(id);
    const walkIn = await walkInRef.get();
    const memberId = walkIn.exists ? (walkIn.data().memberId || id) : id;
    if (walkIn.exists) await walkInRef.update({present: true});
    await c.ctx.churchRef.collection("attendance")
      .doc(`${service.id}_${memberId}`).set({
        churchId: c.ctx.churchId, serviceId: service.id, memberId,
        method: "manual", markedBy: c.ctx.memberId, markedAt: new Date(),
      }, {merge: true});
    const attendance = await loadCollection(c.ctx, "attendance");
    c.send(200, {
      count: attendance.filter((a) => a.serviceId === service.id).length,
    });
  });

  // ----- giving -----

  route("GET", /^\/giving\/funds$/, async (c) => {
    requireApproved(c.ctx);
    const {funds, ledger} = await loadChurchData(c.ctx, ["funds", "ledger"]);
    c.send(200, fundBalances(
      funds.filter((f) => f.active !== false), ledger));
  });

  route("POST", /^\/giving$/, async (c) => {
    requireApproved(c.ctx);
    const check = validateGiveAmount(c.body.amount);
    if (!check.ok) fail(400, check.message);
    const funds = await loadCollection(c.ctx, "funds");
    const fund = funds.find((f) => f.id === c.body.fund ||
      f.name.toLowerCase() === String(c.body.fund || "").toLowerCase());
    if (!fund) fail(400, "Choose a fund to give to");
    const now = Date.now();

    if (c.ctx.demo) {
      const reference = `HUB-DEMO-${now.toString(36).toUpperCase()}-` +
        crypto.randomBytes(3).toString("hex").toUpperCase();
      const receiptNo = `RCPT-${reference.slice(-10)}`;
      const batch = c.db.batch();
      batch.set(c.ctx.churchRef.collection("gifts").doc(reference), {
        churchId: c.ctx.churchId, memberId: c.ctx.memberId,
        fundId: fund.id, amountKobo: check.amountKobo, channel: "demo",
        reference, receiptNumber: receiptNo, status: "completed",
        createdAt: new Date(now),
      });
      batch.set(c.ctx.churchRef.collection("ledger")
        .doc(`gift_${reference}`), {
        churchId: c.ctx.churchId, fundId: fund.id, type: "gift",
        amountKobo: check.amountKobo,
        description: `Demo gift ${receiptNo}`, receiptPhotoUrl: null,
        enteredBy: "system:demo", approvedBy: "system:demo",
        status: "approved", correctsEntryId: null,
        giftReference: reference, createdAt: new Date(now),
      });
      await batch.commit();
      const gifts = await loadCollection(c.ctx, "gifts");
      const streak = streakSide(
        givingWeekKeys(gifts, c.ctx.memberId), now);
      return c.send(200, {
        receiptNo, reference, givingStreak: streak.count,
      });
    }

    if (!deps.paystackSecret) fail(503, "Payments are not configured");
    const email = c.ctx.decoded.email || c.ctx.user?.email;
    if (!email) fail(400, "Add an email address before giving online");
    const reference = `HUB-${now.toString(36).toUpperCase()}-` +
      crypto.randomBytes(4).toString("hex").toUpperCase();
    const initRes = await fetchFn(`${PAYSTACK_API}/transaction/initialize`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${deps.paystackSecret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email, amount: check.amountKobo, reference,
        metadata: {
          churchId: c.ctx.churchId, memberId: c.ctx.uid, fundId: fund.id,
        },
      }),
    });
    const init = await initRes.json().catch(() => ({}));
    if (!initRes.ok || !init.status || !init.data?.authorization_url) {
      fail(502, "Could not start payment. Try again");
    }
    await c.ctx.churchRef.collection("pendingGifts").doc(reference).set({
      churchId: c.ctx.churchId, memberId: c.ctx.uid, fundId: fund.id,
      amountKobo: check.amountKobo, reference, status: "pending",
      createdAt: new Date(now),
    });
    const gifts = await loadCollection(c.ctx, "gifts");
    const streak = streakSide(givingWeekKeys(gifts, c.ctx.memberId), now);
    c.send(200, {
      authorizationUrl: init.data.authorization_url,
      authorization_url: init.data.authorization_url,
      accessCode: init.data.access_code || null,
      reference, receiptNo: "", givingStreak: streak.count,
    });
  });

  route("GET", /^\/giving\/status\/([^/]+)$/, async (c) => {
    requireApproved(c.ctx);
    const reference = c.params[0];
    const giftSnap = await c.ctx.churchRef.collection("gifts")
      .doc(reference).get();
    if (giftSnap.exists) {
      const gift = giftSnap.data();
      if (gift.memberId !== c.ctx.memberId) fail(404, "Gift not found");
      const gifts = await loadCollection(c.ctx, "gifts");
      const streak = streakSide(
        givingWeekKeys(gifts, c.ctx.memberId), Date.now());
      return c.send(200, {
        status: "completed", receiptNo: gift.receiptNumber || "",
        givingStreak: streak.count,
      });
    }
    const pendingSnap = await c.ctx.churchRef.collection("pendingGifts")
      .doc(reference).get();
    if (pendingSnap.exists &&
        pendingSnap.data().memberId === c.ctx.memberId) {
      return c.send(200, {status: "pending", receiptNo: "",
        givingStreak: null});
    }
    fail(404, "Gift not found");
  });

  route("GET", /^\/giving\/history$/, async (c) => {
    requireApproved(c.ctx);
    const {gifts, funds} = await loadChurchData(c.ctx, ["gifts", "funds"]);
    const fundName = new Map(funds.map((f) => [f.id, f.name]));
    const mine = gifts
      .filter((g) => g.memberId === c.ctx.memberId &&
        g.status === "completed")
      .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
    c.send(200, mine.map((g) => ({
      id: g.id, fund: fundName.get(g.fundId) || g.fundId,
      amount: naira(g.amountKobo), createdAt: iso(toMs(g.createdAt)),
      receiptNo: g.receiptNumber || "", method: g.channel || "paystack",
    })));
  });

  // ----- admin -----

  function slicesByFund(entries, funds) {
    const fundName = new Map(funds.map((f) => [f.id, f.name]));
    const totals = new Map();
    for (const e of entries) {
      const name = fundName.get(e.fundId) || e.fundId;
      totals.set(name, (totals.get(name) || 0) + Math.abs(e.amountKobo || 0));
    }
    return [...totals.entries()]
      .map(([name, kobo]) => ({name, amount: naira(kobo)}))
      .sort((a, b) => b.amount - a.amount);
  }

  route("GET", /^\/admin\/dashboard$/, async (c) => {
    requireAdmin(c.ctx);
    const now = Date.now();
    const data = await loadChurchData(c.ctx,
      ["services", "attendance", "gifts", "members", "funds",
        "followUps"]);
    const past = data.services
      .filter((s) => s.countsTowardFollowUp !== false &&
        toMs(s.startsAt) <= now)
      .sort((a, b) => toMs(a.startsAt) - toMs(b.startsAt));
    const trend = past.slice(-6).map((s) =>
      data.attendance.filter((a) => a.serviceId === s.id).length);
    const count = trend[trend.length - 1] || 0;
    const previous = trend.slice(0, -1);
    const average = previous.length
      ? previous.reduce((a, b) => a + b, 0) / previous.length : 0;
    const {startMs, endMs} = periodRange("month", now);
    const monthGifts = data.gifts.filter((g) =>
      g.status === "completed" && toMs(g.createdAt) >= startMs &&
      toMs(g.createdAt) < endMs);
    const approved = data.members.filter((m) => m.status === "approved");
    const alertRule = c.ctx.church.followUpMissThreshold || 2;
    c.send(200, {
      attendance: {
        count, total: approved.length, trend,
        changeVsAverage: average
          ? Math.round(((count - average) / average) * 100) : 0,
      },
      givingThisMonth: naira(
        monthGifts.reduce((sum, g) => sum + (g.amountKobo || 0), 0)),
      givingByFund: slicesByFund(monthGifts, data.funds),
      members: {
        total: approved.length,
        growth: approved.filter((m) =>
          toMs(m.joinedAt) >= startMs && toMs(m.joinedAt) < endMs).length,
      },
      pendingRequests: data.members
        .filter((m) => m.status === "pending").length,
      followUps: approved.filter((m) =>
        missedStreak(data, m.id, now) >= alertRule).length,
    });
  });

  route("GET", /^\/admin\/members$/, async (c) => {
    requireAdmin(c.ctx);
    const now = Date.now();
    const data = await loadChurchData(c.ctx,
      ["members", "services", "attendance"]);
    const alertRule = c.ctx.church.followUpMissThreshold || 2;
    const past = data.services
      .filter((s) => s.countsTowardFollowUp !== false &&
        toMs(s.startsAt) <= now)
      .sort((a, b) => toMs(b.startsAt) - toMs(a.startsAt)).slice(0, 6);
    const pastIds = new Set(past.map((s) => s.id));
    const approved = data.members.filter((m) => m.status === "approved");
    const members = approved.map((m) => {
      const attended = data.attendance.filter((a) =>
        a.memberId === m.id && pastIds.has(a.serviceId)).length;
      const missed = missedStreak(data, m.id, now);
      return adminMemberRow(m, {
        summary: (m.departments || []).join(", ") ||
          (m.family ? `Family: ${m.family}` : "Member"),
        status: missed >= alertRule ? "Follow up" : "Active",
        attendance: `${attended}/${past.length}`,
      });
    });
    const trend = [];
    for (let back = 5; back >= 0; back--) {
      const {year, month} = lagosDate(now);
      const end = Date.UTC(year, month - back, 1) - 3600e3;
      trend.push(approved.filter((m) =>
        toMs(m.joinedAt) != null && toMs(m.joinedAt) < end).length);
    }
    c.send(200, {
      trend, total: approved.length, members,
      requests: data.members.filter((m) => m.status === "pending")
        .map((m) => ({
          id: m.id, name: m.name || "",
          note: [m.family, ...(m.departments || [])]
            .filter(Boolean).join(" · "),
        })),
    });
  });

  route("POST", /^\/admin\/join-requests\/([^/]+)$/, async (c) => {
    requireAdmin(c.ctx);
    const memberRef = c.ctx.churchRef.collection("members")
      .doc(c.params[0]);
    const snap = await memberRef.get();
    if (!snap.exists || snap.data().status !== "pending") {
      fail(404, "Join request not found");
    }
    if (c.body.approve) {
      const batch = c.db.batch();
      batch.update(memberRef, {
        status: "approved", approvedBy: c.ctx.memberId,
        approvedAt: new Date(),
      });
      batch.set(c.ctx.churchRef.collection("roles").doc(c.params[0]),
        {role: "member", grantedBy: c.ctx.memberId, grantedAt: new Date()},
        {merge: true});
      await batch.commit();
    } else {
      await memberRef.delete();
    }
    c.send(204);
  });

  route("GET", /^\/admin\/services$/, async (c) => {
    requireAdmin(c.ctx);
    const services = await loadCollection(c.ctx, "services");
    services.sort((a, b) => toMs(b.startsAt) - toMs(a.startsAt));
    c.send(200, services.map(serviceOut));
  });

  route("POST", /^\/admin\/services$/, async (c) => {
    requireAdmin(c.ctx);
    const {date, topic, preacher, readings, classes, ushers,
      countsForFollowUp, title, id} = c.body;
    const startsAt = toMs(date);
    if (startsAt == null) fail(400, "Service date is required");
    const doc = {
      churchId: c.ctx.churchId, title: title || "Sunday Service",
      startsAt: new Date(startsAt), topic: topic || "",
      preacher: preacher || "", readings: readings || "",
      classes: classes || "",
      ushersOnDuty: Array.isArray(ushers) ? ushers
        : String(ushers || "").split(",").map((s) => s.trim())
          .filter(Boolean),
      countsTowardFollowUp: countsForFollowUp !== false,
    };
    const ref = id
      ? c.ctx.churchRef.collection("services").doc(id)
      : c.ctx.churchRef.collection("services").doc();
    await ref.set(doc, {merge: true});
    c.send(201, {id: ref.id});
  });

  route("GET", /^\/admin\/follow-ups$/, async (c) => {
    requireAdmin(c.ctx);
    const now = Date.now();
    const data = await loadChurchData(c.ctx,
      ["members", "services", "attendance", "followUps"]);
    const alertRule = c.ctx.church.followUpMissThreshold || 2;
    const outcomeBy = new Map(data.followUps.map((f) => [f.id, f.outcome]));
    const list = data.members
      .filter((m) => m.status === "approved")
      .map((m) => ({member: m, missed: missedStreak(data, m.id, now)}))
      .filter(({missed}) => missed >= alertRule)
      .sort((a, b) => b.missed - a.missed)
      .map(({member, missed}) => ({
        id: member.id, name: member.name || "",
        phone: member.phone || "",
        department: (member.departments || [])[0] || "",
        missed, outcome: outcomeBy.get(member.id) || null,
      }));
    c.send(200, list);
  });

  route("POST", /^\/admin\/follow-ups\/([^/]+)\/outcome$/, async (c) => {
    requireAdmin(c.ctx);
    await c.ctx.churchRef.collection("followUps").doc(c.params[0]).set({
      churchId: c.ctx.churchId, memberId: c.params[0],
      outcome: c.body.outcome || null, recordedBy: c.ctx.memberId,
      resolvedAt: c.body.outcome ? new Date() : null,
      updatedAt: new Date(),
    }, {merge: true});
    c.send(204);
  });

  function normalizeRoleInput(role) {
    const map = {
      admin: "churchAdmin", churchAdmin: "churchAdmin",
      pastor: "pastor", "general overseer": "generalOverseer",
      generalOverseer: "generalOverseer", treasurer: "treasurer",
      usher: "usher", "group leader": "groupLeader",
      groupLeader: "groupLeader",
    };
    return map[role] || map[String(role || "").toLowerCase()] || null;
  }

  route("GET", /^\/admin\/roles$/, async (c) => {
    requireAdmin(c.ctx);
    const {roles, members, invites} = await loadChurchData(c.ctx,
      ["roles", "members", "invites"]);
    const memberById = new Map(members.map((m) => [m.id, m]));
    c.send(200, {
      holders: roles.filter((r) => r.role && r.role !== "member")
        .map((r) => ({
          id: r.id, name: memberById.get(r.id)?.name || r.id,
          role: ROLE_LABELS[r.role] || r.role,
        })),
      invites: invites.filter((i) => !i.acceptedBy &&
          (!toMs(i.expiresAt) || toMs(i.expiresAt) > Date.now()))
        .map((i) => ({
          id: i.id, contact: i.invitedContact || "",
          role: ROLE_LABELS[i.role] || i.role,
          expiresInDays: toMs(i.expiresAt)
            ? Math.max(0, Math.ceil(
              (toMs(i.expiresAt) - Date.now()) / 86400e3)) : 7,
        })),
    });
  });

  route("POST", /^\/admin\/invites$/, async (c) => {
    requireAdmin(c.ctx);
    const role = normalizeRoleInput(c.body.role);
    if (!role || !INVITABLE_ROLES.includes(role)) {
      fail(400, "Choose a valid role to invite");
    }
    if (!c.body.contact) fail(400, "Invite contact is required");
    const token = crypto.randomBytes(32).toString("base64url");
    const ref = c.ctx.churchRef.collection("invites").doc();
    await ref.set({
      churchId: c.ctx.churchId, role, invitedContact: c.body.contact,
      tokenHash: hashToken(token), invitedBy: c.ctx.memberId,
      sentByName: c.ctx.member?.name || "", acceptedBy: null,
      expiresAt: new Date(Date.now() + 7 * 86400e3),
      createdAt: new Date(),
    });
    c.send(201, {id: ref.id, inviteId: ref.id, token, expiresInDays: 7});
  });

  route("POST", /^\/admin\/invites\/([^/]+)\/resend$/, async (c) => {
    requireAdmin(c.ctx);
    const ref = c.ctx.churchRef.collection("invites").doc(c.params[0]);
    const snap = await ref.get();
    if (!snap.exists || snap.data().acceptedBy) {
      fail(404, "Invite not found");
    }
    const token = crypto.randomBytes(32).toString("base64url");
    await ref.update({
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 7 * 86400e3),
      resentAt: new Date(),
    });
    c.send(200, {id: ref.id, token, expiresInDays: 7});
  });

  route("DELETE", /^\/admin\/roles\/([^/]+)$/, async (c) => {
    requireAdmin(c.ctx);
    if (c.params[0] === c.ctx.memberId) {
      fail(403, "You cannot remove your own role");
    }
    await c.ctx.churchRef.collection("roles").doc(c.params[0]).delete();
    c.send(204);
  });

  route("POST", /^\/admin\/announcements$/, async (c) => {
    requireAdmin(c.ctx);
    if (!c.body.title) fail(400, "Announcement title is required");
    const ref = c.ctx.churchRef.collection("announcements").doc();
    await ref.set({
      churchId: c.ctx.churchId, title: c.body.title,
      body: c.body.message || "", category: c.body.category || "General",
      pinned: c.body.pinned === true, urgent: c.body.urgent === true,
      fundId: c.body.fundId || null, createdAt: new Date(),
      createdBy: c.ctx.memberId,
    });
    c.send(201, {id: ref.id});
  });

  route("GET", /^\/admin\/funds$/, async (c) => {
    requireAdmin(c.ctx);
    const {funds, ledger} = await loadChurchData(c.ctx, ["funds", "ledger"]);
    const {startMs, endMs} = periodRange(
      c.url.searchParams.get("period"), Date.now());
    const inPeriod = ledger.filter((e) =>
      (!e.status || e.status === "approved") &&
      toMs(e.createdAt) >= startMs && toMs(e.createdAt) < endMs);
    c.send(200, {
      income: slicesByFund(inPeriod.filter((e) => e.amountKobo > 0), funds),
      expense: slicesByFund(inPeriod.filter((e) => e.amountKobo < 0), funds),
      funds: fundBalances(funds.filter((f) => f.active !== false), ledger),
    });
  });

  // ----- finance -----

  function financeRecords(data) {
    const fundName = new Map(data.funds.map((f) => [f.id, f.name]));
    const fromLedger = data.ledger.map((e) => ({
      id: e.id, title: e.description || e.type || "Entry",
      createdAt: iso(toMs(e.createdAt)),
      fund: fundName.get(e.fundId) || e.fundId,
      amount: naira(Math.abs(e.amountKobo || 0)),
      source: e.type || "ledger",
      status: e.status || "approved",
    }));
    const fromExpenses = data.expenses
      .filter((e) => e.status !== "approved")
      .map((e) => ({
        id: e.id, title: e.description || "Expense",
        createdAt: iso(toMs(e.createdAt)),
        fund: fundName.get(e.fundId) || e.fundId,
        amount: naira(Math.abs(e.amountKobo || 0)),
        source: "expense", status: e.status || "pending",
      }));
    return [...fromLedger, ...fromExpenses]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  route("GET", /^\/finance\/overview$/, async (c) => {
    requireFinance(c.ctx);
    const now = Date.now();
    const data = await loadChurchData(c.ctx, ["funds", "ledger", "expenses"]);
    const approved = data.ledger.filter(
      (e) => !e.status || e.status === "approved");
    const {startMs, endMs} = periodRange("month", now);
    const month = approved.filter((e) =>
      toMs(e.createdAt) >= startMs && toMs(e.createdAt) < endMs);
    const sum = (list) => list.reduce((s, e) => s + (e.amountKobo || 0), 0);
    const weeks = [];
    const currentWeek = weekKeyForMs(now);
    for (let back = 7; back >= 0; back--) {
      const key = addWeeks(currentWeek, -back);
      const inWeek = approved.filter((e) =>
        toMs(e.createdAt) != null &&
        weekKeyForMs(toMs(e.createdAt)) === key);
      weeks.push({
        in: naira(sum(inWeek.filter((e) => e.amountKobo > 0))),
        out: naira(-sum(inWeek.filter((e) => e.amountKobo < 0))),
      });
    }
    const lastPayout = c.ctx.church.lastPayout;
    c.send(200, {
      balance: naira(sum(approved)),
      monthDelta: naira(sum(month)),
      weeks,
      funds: fundBalances(
        data.funds.filter((f) => f.active !== false), data.ledger),
      moneyIn: naira(sum(month.filter((e) => e.amountKobo > 0))),
      moneyOut: naira(-sum(month.filter((e) => e.amountKobo < 0))),
      income: slicesByFund(month.filter((e) => e.amountKobo > 0),
        data.funds),
      expense: slicesByFund(month.filter((e) => e.amountKobo < 0),
        data.funds),
      recent: financeRecords(data).slice(0, 10),
      payout: lastPayout ? {
        label: lastPayout.label || "Payout",
        amount: naira(lastPayout.amountKobo || 0),
        matched: lastPayout.matched === true,
      } : null,
    });
  });

  route("GET", /^\/finance\/records$/, async (c) => {
    requireFinance(c.ctx);
    const data = await loadChurchData(c.ctx, ["funds", "ledger", "expenses"]);
    c.send(200, financeRecords(data));
  });

  route("POST", /^\/finance\/records$/, async (c) => {
    requireFinance(c.ctx);
    const {kind, fund: fundInput, amount, date, description} = c.body;
    const check = validateGiveAmount(amount);
    if (!check.ok) fail(400, check.message);
    if (!["gift", "expense"].includes(kind)) {
      fail(400, "Record kind must be gift or expense");
    }
    const funds = await loadCollection(c.ctx, "funds");
    const fund = funds.find((f) => f.id === fundInput ||
      f.name.toLowerCase() === String(fundInput || "").toLowerCase());
    if (!fund) fail(400, "Choose a fund");
    const createdAt = toMs(date) ? new Date(toMs(date)) : new Date();
    let receipt = {};
    if (c.files.receipt) {
      const result = await tryStoreFile(
        c.admin, c.ctx.churchId, "receipt", c.files.receipt);
      receipt = {
        receiptFileName: c.files.receipt.filename,
        receiptStorageStatus: result.stored ? "stored" : "pending",
        receiptStoragePath: result.path,
        receiptPhotoUrl: null,
      };
    }
    if (kind === "gift") {
      const giftRef = c.ctx.churchRef.collection("gifts").doc();
      const receiptNumber =
        `RCPT-CASH-${giftRef.id.slice(0, 8).toUpperCase()}`;
      const batch = c.db.batch();
      batch.set(giftRef, {
        churchId: c.ctx.churchId, memberId: c.ctx.memberId,
        fundId: fund.id, amountKobo: check.amountKobo, channel: "cash",
        reference: `cash_${giftRef.id}`, receiptNumber,
        status: "completed", recordedBy: c.ctx.memberId, createdAt,
        ...receipt,
      });
      batch.set(c.ctx.churchRef.collection("ledger").doc(), {
        churchId: c.ctx.churchId, fundId: fund.id, type: "cashGift",
        amountKobo: check.amountKobo,
        description: description || `Cash gift ${receiptNumber}`,
        receiptPhotoUrl: null, enteredBy: c.ctx.memberId,
        approvedBy: c.ctx.memberId, status: "approved",
        correctsEntryId: null, giftReference: `cash_${giftRef.id}`,
        createdAt, ...receipt,
      });
      await batch.commit();
      return c.send(201, {id: giftRef.id, receiptNumber});
    }
    const ref = c.ctx.churchRef.collection("expenses").doc();
    await ref.set({
      churchId: c.ctx.churchId, fundId: fund.id,
      amountKobo: check.amountKobo,
      description: description || "Expense",
      receiptPhotoUrl: null, enteredBy: c.ctx.memberId,
      status: "pending", approvedBy: null, ledgerEntryId: null,
      createdAt, ...receipt,
    });
    c.send(201, {id: ref.id, status: "pending"});
  });

  route("GET", /^\/finance\/expenses$/, async (c) => {
    requireFinance(c.ctx);
    const {expenses, funds, members} = await loadChurchData(c.ctx,
      ["expenses", "funds", "members"]);
    const fundName = new Map(funds.map((f) => [f.id, f.name]));
    const memberName = new Map(members.map((m) => [m.id, m.name]));
    const list = [...expenses]
      .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt))
      .map((e) => ({
        id: e.id, title: e.description || "Expense",
        fund: fundName.get(e.fundId) || e.fundId,
        amount: naira(Math.abs(e.amountKobo || 0)),
        createdAt: iso(toMs(e.createdAt)),
        submittedBy: memberName.get(e.enteredBy) || e.enteredBy || "",
        submittedByMe: e.enteredBy === c.ctx.memberId,
        status: e.status || "pending",
      }));
    c.send(200, list);
  });

  route("POST", /^\/finance\/expenses\/([^/]+)$/, async (c) => {
    requireFinance(c.ctx);
    const approve = c.body.approve === true;
    const expenseRef = c.ctx.churchRef.collection("expenses")
      .doc(c.params[0]);
    const ledgerRef = c.ctx.churchRef.collection("ledger").doc();
    await c.db.runTransaction(async (tx) => {
      const snap = await tx.get(expenseRef);
      const expense = snap.exists ? snap.data() : null;
      const check = expenseDecisionCheck(expense, c.ctx.memberId, approve);
      if (!check.ok) fail(check.status, check.message);
      if (!approve) {
        tx.update(expenseRef, {
          status: "rejected", approvedBy: c.ctx.memberId,
          decidedAt: new Date(),
        });
        return;
      }
      tx.set(ledgerRef, {
        churchId: c.ctx.churchId, fundId: expense.fundId, type: "expense",
        amountKobo: -Math.abs(expense.amountKobo || 0),
        description: expense.description,
        receiptPhotoUrl: expense.receiptPhotoUrl ?? null,
        enteredBy: expense.enteredBy, approvedBy: c.ctx.memberId,
        status: "approved", correctsEntryId: null, giftReference: null,
        createdAt: new Date(),
      });
      tx.update(expenseRef, {
        status: "approved", approvedBy: c.ctx.memberId,
        ledgerEntryId: ledgerRef.id, decidedAt: new Date(),
      });
    });
    c.send(204);
  });

  function reportFor(data, period, fundInput, nowMs) {
    const {startMs, endMs} = periodRange(period, nowMs);
    const fund = fundInput && fundInput !== "all"
      ? data.funds.find((f) => f.id === fundInput ||
        f.name.toLowerCase() === String(fundInput).toLowerCase())
      : null;
    const approved = data.ledger.filter((e) =>
      (!e.status || e.status === "approved") &&
      (!fund || e.fundId === fund.id));
    const before = approved.filter((e) => toMs(e.createdAt) < startMs);
    const inPeriod = approved.filter((e) =>
      toMs(e.createdAt) >= startMs && toMs(e.createdAt) < endMs);
    const sum = (list) => list.reduce((s, e) => s + (e.amountKobo || 0), 0);
    const opening = sum(before);
    const moneyIn = sum(inPeriod.filter((e) => e.amountKobo > 0));
    const moneyOut = -sum(inPeriod.filter((e) => e.amountKobo < 0));
    return {
      opening: naira(opening), moneyIn: naira(moneyIn),
      moneyOut: naira(moneyOut),
      closing: naira(opening + moneyIn - moneyOut),
      byFund: slicesByFund(inPeriod, data.funds),
      payoutsMatched: false,
      entries: inPeriod,
    };
  }

  route("GET", /^\/finance\/report$/, async (c) => {
    requireFinance(c.ctx);
    const data = await loadChurchData(c.ctx, ["funds", "ledger"]);
    const {entries, ...report} = reportFor(data,
      c.url.searchParams.get("period"), c.url.searchParams.get("fund"),
      Date.now());
    c.send(200, report);
  });

  route("POST", /^\/finance\/report\/export$/, async (c) => {
    requireFinance(c.ctx);
    const data = await loadChurchData(c.ctx, ["funds", "ledger"]);
    const fundName = new Map(data.funds.map((f) => [f.id, f.name]));
    const {entries} = reportFor(data, c.body.period, c.body.fund, Date.now());
    const rows = [["Date", "Description", "Fund", "Type", "Amount (NGN)"]];
    for (const e of [...entries]
      .sort((a, b) => toMs(a.createdAt) - toMs(b.createdAt))) {
      rows.push([
        iso(toMs(e.createdAt)), e.description || "",
        fundName.get(e.fundId) || e.fundId, e.type || "",
        naira(e.amountKobo || 0).toFixed(2),
      ]);
    }
    // Frontend exportReport is typed void; we return the CSV in JSON
    // so the UI can download it. PDF is not generated.
    c.send(200, {
      message: c.body.format === "pdf"
        ? "PDF export is not available yet; CSV provided"
        : "Report exported",
      format: "csv",
      csv: buildCsv(rows),
    });
  });

  // ----- platform -----

  function submissionOut(id, church) {
    return {
      id, name: church.name || "",
      denomination: church.denomination || "",
      address: church.address || church.city || "",
      submittedAt: iso(toMs(church.createdAt)),
      status: church.verificationStatus ||
        (church.verified ? "verified" : "pending"),
      documents: church.proofFileName ? [church.proofFileName] : [],
    };
  }

  route("GET", /^\/platform\/queue$/, async (c) => {
    requireSuper(c.ctx);
    if (c.ctx.demo) {
      const status = c.ctx.church.verificationStatus;
      return c.send(200, status === "pending"
        ? [submissionOut(c.ctx.churchId, c.ctx.church)] : []);
    }
    const snap = await c.db.collection("churches")
      .where("verificationStatus", "==", "pending").get();
    c.send(200, snap.docs.map((d) => submissionOut(d.id, d.data())));
  });

  route("GET", /^\/platform\/submissions\/([^/]+)$/, async (c) => {
    requireSuper(c.ctx);
    if (c.ctx.demo) {
      if (c.params[0] !== c.ctx.churchId) fail(404, "Submission not found");
      return c.send(200, submissionOut(c.ctx.churchId, c.ctx.church));
    }
    const snap = await c.db.collection("churches").doc(c.params[0]).get();
    if (!snap.exists) fail(404, "Submission not found");
    c.send(200, submissionOut(snap.id, snap.data()));
  });

  route("POST", /^\/platform\/submissions\/([^/]+)$/, async (c) => {
    requireSuper(c.ctx);
    const approve = c.body.approve === true;
    if (!approve && !c.body.reason) {
      fail(400, "A reason is required to reject a church");
    }
    const ref = c.ctx.demo
      ? (c.params[0] === c.ctx.churchId ? c.ctx.churchRef : null)
      : c.db.collection("churches").doc(c.params[0]);
    if (!ref) fail(404, "Submission not found");
    const snap = await ref.get();
    if (!snap.exists) fail(404, "Submission not found");
    await ref.update({
      verified: approve,
      verificationStatus: approve ? "verified" : "rejected",
      verificationReason: approve ? null : c.body.reason,
      verifiedBy: c.ctx.memberId, verifiedAt: new Date(),
    });
    c.send(204);
  });

  route("GET", /^\/platform\/churches$/, async (c) => {
    requireSuper(c.ctx);
    if (c.ctx.demo) return c.send(200, await myChurches(c.ctx, c.db));
    const snap = await c.db.collection("churches").get();
    const out = [];
    for (const doc of snap.docs) {
      const members = await doc.ref.collection("members").get();
      out.push({
        church: churchSummary(doc.id, doc.data()),
        membership: "approved",
        since: iso(toMs(doc.data().createdAt)),
        memberCount: members.docs
          .filter((d) => d.data().status === "approved").length,
      });
    }
    c.send(200, out);
  });

  // ----- dispatch -----

  return async function restHandler(req, res) {
    try {
      if (req.method === "OPTIONS") return handleOptions(req, res);
      const url = new URL(req.url, "http://localhost");
      const path = url.pathname.replace(/\/+$/, "") || "/";

      // Credential auth is Firebase Auth on the frontend.
      if (req.method === "POST" && path.startsWith("/auth/") &&
          !["/auth/logout", "/auth/login-role", "/auth/profile",
            "/auth/email-otp/request", "/auth/email-otp/verify"]
            .includes(path)) {
        req.resume();
        return sendJson(req, res, 400, {message: "Use Firebase Auth"});
      }
      if (req.method === "POST" && path === "/auth/logout") {
        req.resume();
        return sendJson(req, res, 204);
      }

      const matched = routes.find((r) =>
        r.method === req.method && r.pattern.test(path));
      if (!matched) {
        return sendJson(req, res, 404, {message: "Not found"});
      }
      const admin = deps.getAdmin();
      const db = deps.getDb();
      if (!admin || !db) {
        return sendJson(req, res, 503,
          {message: "Backend is not configured yet"});
      }
      const ctx = await resolveContext(req, admin, db);
      const {body, files} = ["GET", "DELETE"].includes(req.method)
        ? {body: {}, files: {}} : await parseBody(req);
      const params = matched.pattern.exec(path).slice(1)
        .map((p) => decodeURIComponent(p));
      await matched.handler({
        req, res, url, body, files, params, ctx, admin, db,
        send: (status, payload) => sendJson(req, res, status, payload),
      });
    } catch (error) {
      if (error instanceof HttpError) {
        return sendJson(req, res, error.status, {message: error.message});
      }
      console.error("REST handler failed", req.method, req.url, error);
      return sendJson(req, res, 500,
        {message: "Something went wrong. Try again"});
    }
  };
}

module.exports = {
  createRestHandler,
  ALLOWED_ORIGINS,
  isAllowedOrigin,
  mapRole,
  demoPersona,
  streakSide,
  recapTopPct,
  expenseDecisionCheck,
  adminMemberRow,
  validateGiveAmount,
  distanceMeters,
  parseMultipart,
  buildCsv,
  periodRange,
  normalizePhone,
  profileComplete,
};
