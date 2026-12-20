"use strict";
/**
 * Email OTP verification (custom: Firebase Auth only sends links).
 *
 * Codes are 6 digits, live 10 minutes, allow 5 attempts, and can be
 * resent after a 60s cooldown. Only an HMAC of the code is stored in
 * Firestore (emailOtps/{uid}); the plaintext code exists only in the
 * email. Mail sending is pluggable via env, checked in this order:
 *   RESEND_API_KEY (+ optional MAIL_FROM)  -> Resend HTTP API
 *   SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS (+ optional MAIL_FROM)
 * If neither is configured the mailer is null and the API returns an
 * honest 503 instead of pretending a code was sent.
 */
const crypto = require("crypto");

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60 * 1000;

function generateCode(randomInt = crypto.randomInt) {
  return String(randomInt(0, 1000000)).padStart(6, "0");
}

function hashCode(secret, uid, email, code) {
  return crypto.createHmac("sha256", secret)
    .update(`${uid}:${String(email).toLowerCase()}:${code}`)
    .digest("hex");
}

function hashesMatch(a, b) {
  const ba = Buffer.from(String(a || ""), "hex");
  const bb = Buffer.from(String(b || ""), "hex");
  return ba.length > 0 && ba.length === bb.length &&
    crypto.timingSafeEqual(ba, bb);
}

/** May a new code be sent now? existing = stored record or null. */
function evaluateRequest(existing, nowMs) {
  if (existing?.lastSentAt &&
      nowMs - existing.lastSentAt < RESEND_COOLDOWN_MS) {
    const retryAfterSeconds = Math.ceil(
      (RESEND_COOLDOWN_MS - (nowMs - existing.lastSentAt)) / 1000);
    return {ok: false, status: 429, retryAfterSeconds,
      message: `Wait ${retryAfterSeconds}s before requesting another code`};
  }
  return {ok: true};
}

/**
 * Check a submitted code against the stored record.
 * Returns {ok:true} or {ok:false,status,message,attemptsLeft?}.
 * The caller increments attempts on a wrong code.
 */
function evaluateVerify(record, submittedHash, nowMs) {
  if (!record?.codeHash) {
    return {ok: false, status: 400,
      message: "No code was requested. Tap Resend to get one"};
  }
  if ((record.attempts || 0) >= MAX_ATTEMPTS) {
    return {ok: false, status: 429,
      message: "Too many wrong codes. Request a new code"};
  }
  if (nowMs > record.expiresAt) {
    return {ok: false, status: 410,
      message: "That code has expired. Request a new code"};
  }
  if (!hashesMatch(record.codeHash, submittedHash)) {
    const attemptsLeft = MAX_ATTEMPTS - (record.attempts || 0) - 1;
    return {ok: false, status: 400, attemptsLeft,
      message: attemptsLeft > 0
        ? `Wrong code. ${attemptsLeft} attempt${attemptsLeft === 1 ? "" : "s"} left`
        : "Wrong code. Request a new code"};
  }
  return {ok: true};
}

function otpEmail(email, code) {
  return {
    to: email,
    subject: `${code} is your Hub verification code`,
    text: `Your Hub verification code is ${code}. ` +
      "It expires in 10 minutes. If you did not sign up for Hub, " +
      "ignore this email.",
    html: `<p>Your Hub verification code is <b>${code}</b>.</p>` +
      "<p>It expires in 10 minutes. If you did not sign up for Hub, " +
      "ignore this email.</p>",
  };
}

/**
 * Build a mailer from env, or null when no sender is configured.
 * deps.fetchFn / deps.createTransport are injectable for tests.
 * Mailer shape: {kind, send({to,subject,text,html}) -> Promise<void>}
 */
function createMailer(env = process.env, deps = {}) {
  const from = env.MAIL_FROM || "Hub <onboarding@resend.dev>";
  if (env.RESEND_API_KEY) {
    const fetchFn = deps.fetchFn || fetch;
    return {
      kind: "resend",
      async send({to, subject, text, html}) {
        const res = await fetchFn("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.RESEND_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({from, to, subject, text, html}),
        });
        if (!res.ok) {
          const detail = await res.text().catch(() => "");
          throw new Error(
            `Resend rejected the email (${res.status}) ${detail.slice(0, 200)}`);
        }
      },
    };
  }
  if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) {
    const createTransport = deps.createTransport ||
      ((opts) => require("nodemailer").createTransport(opts));
    const transport = createTransport({
      host: env.SMTP_HOST,
      port: Number(env.SMTP_PORT || 587),
      secure: Number(env.SMTP_PORT || 587) === 465,
      auth: {user: env.SMTP_USER, pass: env.SMTP_PASS},
    });
    return {
      kind: "smtp",
      async send({to, subject, text, html}) {
        await transport.sendMail({
          from: env.MAIL_FROM || env.SMTP_USER, to, subject, text, html});
      },
    };
  }
  return null;
}

module.exports = {
  CODE_TTL_MS, MAX_ATTEMPTS, RESEND_COOLDOWN_MS,
  generateCode, hashCode, hashesMatch,
  evaluateRequest, evaluateVerify, otpEmail, createMailer,
};
