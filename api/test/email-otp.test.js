"use strict";
const {test} = require("node:test");
const assert = require("node:assert");
const {
  generateCode, hashCode, evaluateRequest, evaluateVerify,
  createMailer, CODE_TTL_MS,
} = require("../email-otp");
const {createRestHandler} = require("../rest");

test("codes are 6 digits, hashes are code-specific", () => {
  assert.match(generateCode(() => 42), /^000042$/);
  assert.match(generateCode(), /^\d{6}$/);
  const h = hashCode("s", "uid1", "A@Example.com", "123456");
  assert.equal(h, hashCode("s", "uid1", "a@example.com", "123456"));
  assert.notEqual(h, hashCode("s", "uid1", "a@example.com", "123457"));
  assert.notEqual(h, hashCode("s", "uid2", "a@example.com", "123456"));
});

test("resend cooldown and verify lifecycle rules", () => {
  const now = 1_000_000;
  assert.equal(evaluateRequest(null, now).ok, true);
  const gate = evaluateRequest({lastSentAt: now - 1000}, now);
  assert.equal(gate.ok, false);
  assert.equal(gate.status, 429);
  assert.equal(gate.retryAfterSeconds, 59);
  assert.equal(evaluateRequest({lastSentAt: now - 61000}, now).ok, true);

  const record = {
    codeHash: hashCode("s", "u", "a@b.c", "123456"),
    expiresAt: now + CODE_TTL_MS, attempts: 0,
  };
  assert.equal(evaluateVerify(record,
    hashCode("s", "u", "a@b.c", "123456"), now).ok, true);
  const wrong = evaluateVerify(record,
    hashCode("s", "u", "a@b.c", "000000"), now);
  assert.equal(wrong.status, 400);
  assert.equal(wrong.attemptsLeft, 4);
  assert.equal(evaluateVerify(record, record.codeHash,
    now + CODE_TTL_MS + 1).status, 410);
  assert.equal(evaluateVerify({...record, attempts: 5},
    record.codeHash, now).status, 429);
  assert.equal(evaluateVerify(null, "x", now).status, 400);
});

test("mailer: none configured is null, Resend and SMTP are pluggable", async () => {
  assert.equal(createMailer({}), null);
  const sent = [];
  const resend = createMailer({RESEND_API_KEY: "test-key"}, {
    fetchFn: async (url, init) => {
      sent.push({url, body: JSON.parse(init.body)});
      return {ok: true, status: 200, text: async () => ""};
    },
  });
  assert.equal(resend.kind, "resend");
  await resend.send({to: "a@b.c", subject: "s", text: "t", html: "h"});
  assert.equal(sent[0].url, "https://api.resend.com/emails");
  assert.equal(sent[0].body.to, "a@b.c");

  const smtpSent = [];
  const smtp = createMailer(
    {SMTP_HOST: "smtp.example.com", SMTP_USER: "u", SMTP_PASS: "p"},
    {createTransport: () => ({
      sendMail: async (m) => smtpSent.push(m),
    })});
  assert.equal(smtp.kind, "smtp");
  await smtp.send({to: "a@b.c", subject: "s", text: "t", html: "h"});
  assert.equal(smtpSent[0].from, "u");
});

// Minimal Firestore/Admin fakes for the two OTP routes.
function fakeBackend({mailer}) {
  const store = new Map();
  const docRef = (path) => ({
    async get() {
      const data = store.get(path);
      return {exists: data !== undefined, data: () => data};
    },
    async set(data, opts) {
      store.set(path, opts?.merge ? {...store.get(path), ...data} : data);
    },
    async delete() { store.delete(path); },
    collection: (name) => collectionRef(`${path}/${name}`),
  });
  const collectionRef = (path) => ({
    doc: (id) => docRef(`${path}/${id}`),
    async get() { return {docs: [], size: 0, empty: true}; },
  });
  const db = {collection: (name) => collectionRef(name)};
  const updatedUsers = [];
  const admin = {auth: () => ({
    verifyIdToken: async () => ({
      uid: "uid1", email: "shay@example.com", email_verified: false,
      firebase: {sign_in_provider: "password"},
    }),
    updateUser: async (uid, patch) => updatedUsers.push({uid, patch}),
  })};
  let clock = 1_700_000_000_000;
  const handler = createRestHandler({
    getAdmin: () => admin, getDb: () => db, paystackSecret: "x",
    mailer, otpSecret: "test-secret", now: () => clock,
  });
  const call = async (path, body) => {
    let status; let payload = "";
    const req = {
      method: "POST", url: path,
      headers: {authorization: "Bearer tok", origin: "https://devshaydez.github.io"},
      resume() {},
      on(event, cb) {
        if (event === "data") cb(Buffer.from(JSON.stringify(body)));
        if (event === "end") cb();
      },
    };
    const res = {
      writeHead(s) { status = s; },
      end(p) { payload = p || ""; },
    };
    await handler(req, res);
    return {status, body: payload ? JSON.parse(payload) : null};
  };
  return {call, store, updatedUsers, advance: (ms) => { clock += ms; }};
}

test("OTP lifecycle: request, cooldown, wrong code, verify, verified flag", async () => {
  const inbox = [];
  const mailer = {kind: "fake", send: async (m) => inbox.push(m)};
  const {call, store, updatedUsers, advance} = fakeBackend({mailer});

  const req1 = await call("/auth/email-otp/request", {});
  assert.equal(req1.status, 200);
  assert.equal(req1.body.sent, true);
  assert.equal(inbox.length, 1);
  const code = inbox[0].subject.match(/\d{6}/)[0];
  const record = store.get("emailOtps/uid1");
  assert.ok(record.codeHash);
  assert.notEqual(record.codeHash, code); // plaintext never stored
  assert.equal(JSON.stringify(record).includes(code), false);

  const req2 = await call("/auth/email-otp/request", {});
  assert.equal(req2.status, 429); // 60s cooldown

  const wrong = code === "000000" ? "000001" : "000000";
  const bad = await call("/auth/email-otp/verify", {code: wrong});
  assert.equal(bad.status, 400);
  assert.equal(bad.body.attemptsLeft, 4);
  assert.equal(store.get("emailOtps/uid1").attempts, 1);

  const good = await call("/auth/email-otp/verify", {code});
  assert.equal(good.status, 200);
  assert.equal(good.body.verified, true);
  assert.equal(store.has("emailOtps/uid1"), false);
  assert.deepEqual(updatedUsers,
    [{uid: "uid1", patch: {emailVerified: true}}]);
  assert.equal(store.get("users/uid1").emailVerified, true);

  // Expiry: a fresh code dies after 10 minutes (fresh backend, since
  // the user above is already verified and request short-circuits).
  const inbox2 = [];
  const fresh = fakeBackend({
    mailer: {kind: "fake", send: async (m) => inbox2.push(m)}});
  await fresh.call("/auth/email-otp/request", {});
  const code2 = inbox2[0].subject.match(/\d{6}/)[0];
  fresh.advance(CODE_TTL_MS + 1000);
  const expired = await fresh.call("/auth/email-otp/verify", {code: code2});
  assert.equal(expired.status, 410);
});

test("no mail sender configured: honest 503, nothing sent or stored", async () => {
  const {call, store} = fakeBackend({mailer: null});
  const res = await call("/auth/email-otp/request", {});
  assert.equal(res.status, 503);
  assert.match(res.body.message, /mail sender not configured/);
  assert.equal(store.has("emailOtps/uid1"), false);
});
