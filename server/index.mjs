import {providers,beginSocial,finishSocial} from "./social.mjs";
import http from "node:http";
import { createClient } from "@libsql/client";
import {
  randomUUID,
  randomBytes,
  scrypt,
  timingSafeEqual,
  createHash,
  createPublicKey,
  verify,
} from "node:crypto";
import { promisify } from "node:util";
import { mkdirSync, statSync, createReadStream } from "node:fs";
import { dirname, resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = resolve(root, "dist");
if (process.env.VERCEL && !process.env.TURSO_DATABASE_URL) {
  throw new Error("Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Vercel before deploying Taskfolio.");
}
if (process.env.TURSO_DATABASE_URL && !process.env.TURSO_DATABASE_URL.startsWith("file:") && !process.env.TURSO_AUTH_TOKEN) {
  throw new Error("Set TURSO_AUTH_TOKEN for the hosted Taskfolio database.");
}
const database = process.env.DATABASE_PATH || resolve(root, "data/taskfolio.sqlite");
if (!process.env.TURSO_DATABASE_URL) mkdirSync(dirname(database), { recursive: true });
const db = createClient({
  url: process.env.TURSO_DATABASE_URL || "file:" + database,
  authToken: process.env.TURSO_AUTH_TOKEN || undefined,
});
const all = async (sql, ...args) => (await db.execute({sql,args})).rows;
const one = async (sql, ...args) => (await all(sql,...args))[0];
const run = async (sql, ...args) => db.execute({sql,args});
const schema = `
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password TEXT,googleSub TEXT UNIQUE);
 CREATE TABLE IF NOT EXISTS social_accounts(subject TEXT PRIMARY KEY,userId TEXT NOT NULL REFERENCES users(id));
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,userId TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS teams(id TEXT PRIMARY KEY,name TEXT NOT NULL,hostId TEXT NOT NULL REFERENCES users(id));
 CREATE TABLE IF NOT EXISTS members(teamId TEXT REFERENCES teams(id),userId TEXT REFERENCES users(id),PRIMARY KEY(teamId,userId));
 CREATE TABLE IF NOT EXISTS invites(token TEXT PRIMARY KEY,email TEXT NOT NULL,teamId TEXT REFERENCES teams(id),expires INTEGER NOT NULL,UNIQUE(teamId,email));
 CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL,dueDate TEXT NOT NULL,teamId TEXT REFERENCES teams(id),project TEXT NOT NULL,assigneeId TEXT REFERENCES users(id),ownerId TEXT REFERENCES users(id),completed INTEGER NOT NULL,createdAt TEXT NOT NULL,subtasks TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY,taskId TEXT REFERENCES tasks(id) ON DELETE CASCADE,text TEXT NOT NULL,authorId TEXT REFERENCES users(id),createdAt TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS taskOwner ON tasks(ownerId);
 CREATE INDEX IF NOT EXISTS teamTasks ON tasks(teamId);
 CREATE INDEX IF NOT EXISTS taskComments ON comments(taskId);
`;
let ready;
async function initialize() {
  await run("PRAGMA foreign_keys=ON");
  for (const statement of schema.split(";").map(s=>s.trim()).filter(Boolean)) await run(statement);
  const columns = new Set((await all("PRAGMA table_info(tasks)")).map(x=>x.name));
  for (const [name,sql] of [["ongoing","INTEGER NOT NULL DEFAULT 0"],["dueTime","TEXT NOT NULL DEFAULT ''"],["progress","INTEGER NOT NULL DEFAULT 0"],["completedAt","TEXT"],["category","TEXT NOT NULL DEFAULT 'Other'"],["effort","TEXT NOT NULL DEFAULT 'Medium'"],["priority","TEXT NOT NULL DEFAULT 'Medium'"],["originalDueDate","TEXT NOT NULL DEFAULT ''"],["shiftCount","INTEGER NOT NULL DEFAULT 0"]]) {
    if (!columns.has(name)) {
      try { await run("ALTER TABLE tasks ADD COLUMN "+name+" "+sql); }
      catch (error) { if (!String(error).includes("duplicate column name")) throw error; }
    }
  }
  await run("CREATE TABLE IF NOT EXISTS goal_checkins(taskId TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,userId TEXT NOT NULL REFERENCES users(id),day TEXT NOT NULL,minutes INTEGER NOT NULL,note TEXT NOT NULL,createdAt TEXT NOT NULL,PRIMARY KEY(taskId,userId,day))");
}
ready = initialize();
const fingerprint = (v) => createHash("sha256").update(v).digest("hex");
const token = () => randomBytes(32).toString("hex");
const now = () => new Date().toISOString();
const day = 86400000;
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const check = (condition, message) => {
  if (!condition) fail(400, message);
};
const clean = (value, max, label, required = false) => {
  check(
    typeof value === "string" &&
      value.trim().length <= max &&
      (!required || value.trim()),
    "Enter a valid " + label + ".",
  );
  return value.trim();
};
const emailAddress = (v) => {
  const email = clean(v, 254, "email address", true).toLowerCase();
  check(
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
    "Enter a valid email address.",
  );
  return email;
};
const json = (res, data, status = 200) => {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
};
async function body(req) {
  if (typeof req.body === "string") {
    try {
      const parsed = JSON.parse(req.body);
      check(parsed && typeof parsed === "object" && !Array.isArray(parsed), "Expected a JSON object.");
      return parsed;
    } catch (error) {
      if (error.status) throw error;
      fail(400, "Invalid JSON.");
    }
  }
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    check(!Array.isArray(req.body), "Expected a JSON object.");
    return req.body;
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 100000) fail(413, "Request is too large.");
    chunks.push(chunk);
  }
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString() || "{}");
  } catch {
    fail(400, "Invalid JSON.");
  }
  check(
    value && typeof value === "object" && !Array.isArray(value),
    "Expected a JSON object.",
  );
  return value;
}
const cookie = (req) =>
  /(?:^|;\s*)tf_session=([a-f0-9]{64})(?:;|$)/.exec(
    req.headers.cookie || "",
  )?.[1];
const keyDerive = promisify(scrypt);
async function authHash(password, salt) {
  return (await keyDerive(password, salt, 64)).toString("hex");
}
function setCookie(res, value, age) {
  const secure =
    process.env.COOKIE_SECURE === "true" ||
    process.env.NODE_ENV === "production";
  res.setHeader(
    "Set-Cookie",
    "tf_session=" +
      value +
      "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" +
      age +
      (secure ? "; Secure" : ""),
  );
}
async function startSession(req, res, id) {
  const fresh = token();
  await run(
    "DELETE FROM sessions WHERE expires <= ? OR token = ?",
    Date.now(),
    fingerprint(cookie(req) || ""),
  );
  await run(
    "INSERT INTO sessions VALUES(?,?,?)",
    fingerprint(fresh),
    id,
    Date.now() + 14 * day,
  );
  setCookie(res, fresh, 14 * 86400);
}
const rates = new Map();
function throttle(req) {
  const ip = req.headers["x-forwarded-for"]?.split(",")[0] || req.socket?.remoteAddress || "unknown";
  const record = rates.get(ip);
  if (!record || record.expires <= Date.now())
    rates.set(ip, { n: 1, expires: Date.now() + 60000 });
  else if (++record.n > 40)
    fail(429, "Too many attempts. Try again in a minute.");
}
setInterval(() => {
  for (const [k, v] of rates) if (v.expires <= Date.now()) rates.delete(k);
}, 60000).unref();
let keys = [],
  refreshAt = 0;
async function googleIdentity(jwt) {
  if (!process.env.GOOGLE_CLIENT_ID)
    fail(503, "Google sign-in needs a configured client ID.");
  try {
    const [h, p, s, ...rest] = clean(jwt, 16384, "credential", true).split(".");
    const header = JSON.parse(Buffer.from(h, "base64url"));
    if (rest.length || !s || header.alg !== "RS256") throw Error();
    if (refreshAt <= Date.now()) {
      const r = await fetch("https://www.googleapis.com/oauth2/v3/certs", {
        signal: AbortSignal.timeout(6000),
      });
      if (!r.ok) throw Error();
      keys = (await r.json()).keys;
      refreshAt = Date.now() + 300000;
    }
    const jwk = keys.find((k) => k.kid === header.kid && k.kty === "RSA");
    if (
      !jwk ||
      !verify(
        "RSA-SHA256",
        Buffer.from(h + "." + p),
        createPublicKey({ key: jwk, format: "jwk" }),
        Buffer.from(s, "base64url"),
      )
    )
      throw Error();
    const claims = JSON.parse(Buffer.from(p, "base64url"));
    if (
      !["accounts.google.com", "https://accounts.google.com"].includes(
        claims.iss,
      ) ||
      claims.aud !== process.env.GOOGLE_CLIENT_ID ||
      !(claims.exp * 1000 > Date.now()) ||
      claims.iat * 1000 > Date.now() + 60000 ||
      claims.email_verified !== true ||
      !claims.sub
    )
      throw Error();
    return {
      sub: claims.sub,
      email: emailAddress(claims.email),
      name: clean(claims.name || claims.email, 254, "name", true),
    };
  } catch {
    fail(401, "Google could not verify this sign-in. Please try again.");
  }
}
const isMember = async (team, user) =>
  !!(await one("SELECT 1 FROM members WHERE teamId=? AND userId=?", team, user));
const host = async (team, user) =>
  !!(await one("SELECT 1 FROM teams WHERE id=? AND hostId=?", team, user));
async function taskAccess(id, user, edit) {
  const t = await one("SELECT * FROM tasks WHERE id=?", id);
  if (!t || (t.teamId ? !await isMember(t.teamId, user) : t.ownerId !== user))
    fail(404, "Task not found.");
  if (
    edit &&
    t.ownerId !== user &&
    t.assigneeId !== user &&
    !await host(t.teamId, user)
  )
    fail(403, "Only the owner, assignee, or team host can edit this task.");
  return t;
}
async function state(user) {
  const data = {
    user: user || null,
    socialProviders: providers(),
    googleClientId: process.env.GOOGLE_CLIENT_ID || "",
    teams: [],
    tasks: [],
  };
  if (!user) return data;
  data.teams = await all(
    "SELECT t.* FROM teams t JOIN members m ON m.teamId=t.id WHERE m.userId=? ORDER BY t.rowid",
    user.id,
  );
  for (const t of data.teams)
    t.members = await all(
      "SELECT u.id,u.name,u.email FROM users u JOIN members m ON m.userId=u.id WHERE m.teamId=? ORDER BY u.name",
      t.id,
    );
  data.tasks = await all(
    "SELECT * FROM tasks WHERE (teamId IS NULL AND ownerId=?) OR teamId IN (SELECT teamId FROM members WHERE userId=?) ORDER BY createdAt DESC",
    user.id,
    user.id,
  );
  for (const t of data.tasks) {
    t.completed = !!t.completed;
    t.subtasks = JSON.parse(t.subtasks);
    t.ongoing = Boolean(t.ongoing);
    t.checkins = await all("SELECT * FROM goal_checkins WHERE taskId=? ORDER BY day DESC",t.id);
    t.comments = await all(
      "SELECT c.id,c.text,c.authorId,c.createdAt,u.name AS authorName FROM comments c JOIN users u ON u.id=c.authorId WHERE taskId=? ORDER BY c.rowid",
      t.id,
    );
  }
  return data;
}
async function taskFields(b, old, uid) {
  const value = { ...old, ...b };
  const title = clean(value.title, 240, "task title", true);
  const description = clean(value.description ?? "", 6000, "description");
  const project = clean(value.project ?? "", 120, "project");
  const dueDate = value.dueDate ?? "";
  const category = clean(value.category ?? "Other", 60, "category", true);
  const effort = value.effort ?? "Medium";
  const priority = value.priority ?? "Medium";
  check(["Light","Medium","Hard"].includes(effort), "Choose a valid effort level.");
  check(["Low","Medium","High","Urgent"].includes(priority), "Choose a valid priority.");
  const shifted = !!old && !!old.dueDate && old.dueDate !== dueDate;
  const originalDueDate = old?.originalDueDate || old?.dueDate || dueDate;
  const shiftCount = (old?.shiftCount || 0) + (shifted ? 1 : 0);
  const dueTime = value.dueTime ?? "";
  check(typeof dueTime === "string" && (dueTime === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(dueTime)) && (!dueTime || dueDate), "Choose a valid deadline time.");
  const progress = value.completed ? 100 : (value.progress ?? 0);
  check(Number.isInteger(progress) && progress >= 0 && progress <= 100, "Choose progress from 0 to 100.");
  const completedAt = value.completed ? old?.completedAt || now() : null;
  if (dueDate) {
    check(
      typeof dueDate === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(dueDate) &&
        !isNaN(Date.parse(dueDate)) &&
        new Date(dueDate).toISOString().slice(0, 10) === dueDate,
      "Choose a valid due date.",
    );
  } else check(dueDate === "", "Choose a valid due date.");
  const teamId = value.teamId || null;
  if (old && old.teamId !== teamId)
    fail(400, "Task workspace cannot be changed.");
  if (teamId && (typeof teamId !== "string" || !await isMember(teamId, uid)))
    fail(403, "Choose a team you belong to.");
  const assigneeId = value.assigneeId || (teamId ? null : uid);
  if (
    assigneeId &&
    (typeof assigneeId !== "string" ||
      (teamId ? !await isMember(teamId, assigneeId) : assigneeId !== uid))
  )
    fail(400, "Choose an assignee from this workspace.");
  let subtasks = b.subtasks ?? (old ? JSON.parse(old.subtasks) : []);
  check(
    Array.isArray(subtasks) && subtasks.length <= 120,
    "Use at most 120 subtasks.",
  );
  subtasks = subtasks.map((s) => {
    check(s && typeof s === "object", "Invalid subtask.");
    return {
      id: s.id ? clean(s.id, 100, "subtask ID", true) : randomUUID(),
      title: clean(s.title, 240, "subtask title", true),
      done: s.done === true,
    };
  });
  check(
    new Set(subtasks.map((s) => s.id)).size === subtasks.length,
    "Each subtask needs a unique ID.",
  );
  if ("completed" in b)
    check(typeof b.completed === "boolean", "Invalid completion state.");
  if ("ongoing" in b) check(typeof b.ongoing === "boolean","Invalid goal type.");
  return [
    title,
    description,
    dueDate,
    teamId,
    project,
    assigneeId,
    value.completed ? 1 : 0,
    JSON.stringify(subtasks),
    value.ongoing ? 1 : 0,
    dueTime,progress,completedAt,category,effort,priority,originalDueDate,shiftCount,
  ];
}
async function api(req, res, path) {
  const method = req.method;
  await ready;
  const user = await one(
    "SELECT u.id,u.email,u.name FROM users u JOIN sessions s ON s.userId=u.id WHERE s.token=? AND s.expires>?",
    fingerprint(cookie(req) || ""),
    Date.now(),
  );
  if (method === "GET" && path.startsWith("/api/social/")) {
    throttle(req);
    const provider = path.slice("/api/social/".length);
    if (providers().includes(provider)) return beginSocial(provider,res);
    if (provider !== "callback") fail(404,"Provider unavailable.");
    let dest = "/";
    try {
      const identity = await finishSocial(req);
      let id = (await one("SELECT userId FROM social_accounts WHERE subject=?", identity.subject))?.userId;
      if (!id) {
        const email = emailAddress(identity.email);
        if (await one("SELECT id FROM users WHERE email=?",email)) fail(409,"Use your original sign-in method for this email.");
        id = randomUUID();
        await db.batch([
          {sql:"INSERT INTO users(id,email,name) VALUES(?,?,?)",args:[id,email,clean(identity.name,254,"name",true)]},
          {sql:"INSERT INTO social_accounts VALUES(?,?)",args:[identity.subject,id]},
        ],"write");
      }
      await startSession(req,res,id);
    } catch (error) {
      dest = error.status === 409 ? "/?signin=existing" : "/?signin=retry";
    }
    const sessionCookie = res.getHeader("Set-Cookie");
    res.setHeader("Set-Cookie",[...(sessionCookie?[sessionCookie]:[]),"tf_flow=; Path=/api/social/callback; Max-Age=0; HttpOnly; SameSite=Lax"]);
    res.writeHead(303,{Location:dest,"Cache-Control":"no-store"});
    return res.end();
  }
  if (method === "GET" && path === "/api/state") return json(res, await state(user));
  if (!["POST", "PATCH", "DELETE"].includes(method))
    fail(404, "Unknown endpoint.");
  // Require JSON, preventing cross-origin HTML forms from invoking mutations.
  if (
    (req.headers["content-type"] || "").split(";")[0].trim() !==
    "application/json"
  )
    fail(415, "Use application/json.");
  const b = await body(req);
  if (
    method === "POST" &&
    ["/api/auth/register", "/api/auth/login", "/api/auth/google"].includes(path)
  ) {
    throttle(req);
    let id;
    if (path === "/api/auth/google") {
      const g = await googleIdentity(b.credential);
      const existing = await one("SELECT id FROM users WHERE googleSub=?", g.sub);
      if (existing) id = existing.id;
      else {
        if (await one("SELECT 1 FROM users WHERE email=?", g.email))
          fail(
            409,
            "This email already has a password account. Sign in with your password.",
          );
        id = randomUUID();
        await run(
          "INSERT INTO users(id,email,name,googleSub) VALUES(?,?,?,?)",
          id,
          g.email,
          g.name,
          g.sub,
        );
      }
    } else {
      const email = emailAddress(b.email);
      check(
        typeof b.password === "string" &&
          b.password.length > 0 &&
          b.password.length <= 256,
        "Enter a valid password.",
      );
      if (path === "/api/auth/register") {
        check(
          b.password.length >= 10,
          "Use at least 10 characters for your password.",
        );
        const name = clean(b.name || email.split("@")[0], 120, "name", true);
        const salt = randomBytes(16).toString("hex");
        const hash = await authHash(b.password, salt);
        if (await one("SELECT 1 FROM users WHERE email=?", email))
          fail(409, "An account already uses this email.");
        id = randomUUID();
        await run(
          "INSERT INTO users(id,email,name,password) VALUES(?,?,?,?)",
          id,
          email,
          name,
          salt + ":" + hash,
        );
      } else {
        const found = await one("SELECT id,password FROM users WHERE email=?", email);
        const [salt, expected] = (
          found?.password || "dummy:" + "0".repeat(128)
        ).split(":");
        const actual = await authHash(b.password, salt);
        if (
          !timingSafeEqual(
            Buffer.from(expected, "hex"),
            Buffer.from(actual, "hex"),
          ) ||
          !found?.password
        )
          fail(401, "Email or password is incorrect.");
        id = found.id;
      }
    }
    await startSession(req, res, id);
    return json(res, { ok: true, id });
  }
  if (!user) fail(401, "Sign in to continue.");
  const uid = user.id;
  if (method === "POST" && path === "/api/auth/logout") {
    await run("DELETE FROM sessions WHERE token=?", fingerprint(cookie(req) || ""));
    setCookie(res, "", 0);
    return json(res, { ok: true });
  }
  if (method === "POST" && path === "/api/teams") {
    const id = randomUUID(),
      name = clean(b.name, 120, "team name", true);
    await db.batch([
      {sql:"INSERT INTO teams VALUES(?,?,?)",args:[id,name,uid]},
      {sql:"INSERT INTO members VALUES(?,?)",args:[id,uid]},
    ],"write");
    return json(res, { ok: true, id }, 201);
  }
  const inviteMatch = path.match(/^\/api\/teams\/([^/]+)\/invites$/);
  if (method === "POST" && inviteMatch) {
    const team = inviteMatch[1],
      email = emailAddress(b.email);
    if (!await host(team, uid)) fail(403, "Only the host can invite members.");
    if (
      await one(
        "SELECT 1 FROM members m JOIN users u ON u.id=m.userId WHERE teamId=? AND u.email=?",
        team,
        email,
      )
    )
      fail(409, "This person already belongs to the team.");
    const fresh = token();
    await run(
      "INSERT INTO invites VALUES(?,?,?,?) ON CONFLICT(teamId,email) DO UPDATE SET token=excluded.token, expires=excluded.expires",
      fingerprint(fresh),
      email,
      team,
      Date.now() + 7 * day,
    );
    return json(res, { ok: true, token: fresh }, 201);
  }
  if (method === "POST" && path === "/api/invites/accept") {
    const hashed = fingerprint(clean(b.token, 128, "invitation", true));
    const inv = await one(
      "SELECT email,teamId FROM invites WHERE token=? AND expires>?",
      hashed,
      Date.now(),
    );
    if (!inv) fail(404, "This invitation has expired or was already used.");
    if (inv.email !== user.email)
      fail(
        403,
        "Sign in with the email address this invitation was created for.",
      );
    await db.batch([
      {sql:"INSERT OR IGNORE INTO members VALUES(?,?)",args:[inv.teamId,uid]},
      {sql:"DELETE FROM invites WHERE token=?",args:[hashed]},
    ],"write");
    return json(res, { ok: true, id: inv.teamId });
  }
  if (method === "POST" && path === "/api/tasks") {
    const id = randomUUID();
    const fields = await taskFields(b, null, uid);
    await run(
      "INSERT INTO tasks(title,description,dueDate,teamId,project,assigneeId,completed,subtasks,ongoing,dueTime,progress,completedAt,category,effort,priority,originalDueDate,shiftCount,id,ownerId,createdAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      ...fields,
      id,
      uid,
      now(),
    );
    return json(res, { ok: true, id }, 201);
  }
  const checkinMatch = path.match(/^\/api\/tasks\/([^/]+)\/checkins$/);
  if (checkinMatch && method === "POST") {
    const task = await taskAccess(checkinMatch[1],uid,true);
    check(task.ongoing && !task.completed,"Choose an active ongoing goal.");
    const date = clean(b.day,10,"check-in date",true);
    check(/^\d{4}-\d{2}-\d{2}$/.test(date) && !isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date,"Choose a valid date.");
    check(Math.abs(Date.now()-Date.parse(date)) < 48*60*60*1000,"Check in for today.");
    check(Number.isInteger(b.minutes) && b.minutes>=1 && b.minutes<=1440,"Enter 1 to 1440 minutes.");
    const note = clean(b.note || "",2000,"session note");
    await run("INSERT INTO goal_checkins VALUES(?,?,?,?,?,?) ON CONFLICT(taskId,userId,day) DO UPDATE SET minutes=excluded.minutes,note=excluded.note",task.id,uid,date,b.minutes,note,now());
    return json(res,{ok:true},201);
  }
  const taskMatch = path.match(/^\/api\/tasks\/([^/]+)(\/comments)?$/);
  if (taskMatch) {
    const [, id, comments] = taskMatch;
    if (comments && method === "POST") {
      await taskAccess(id, uid, false);
      await run(
        "INSERT INTO comments VALUES(?,?,?,?,?)",
        randomUUID(),
        id,
        clean(b.text, 4000, "comment", true),
        uid,
        now(),
      );
      return json(res, { ok: true }, 201);
    }
    if (!comments && ["PATCH", "DELETE"].includes(method)) {
      const t = await taskAccess(id, uid, true);
      if (method === "DELETE") await run("DELETE FROM tasks WHERE id=?", id);
      else
        await run(
          "UPDATE tasks SET title=?,description=?,dueDate=?,teamId=?,project=?,assigneeId=?,completed=?,subtasks=?,ongoing=?,dueTime=?,progress=?,completedAt=?,category=?,effort=?,priority=?,originalDueDate=?,shiftCount=? WHERE id=?",
          ...await taskFields(b, t, uid),
          id,
        );
      return json(res, { ok: true, id });
    }
  }
  fail(404, "Unknown endpoint.");
}
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};
export async function handleRequest(req, res) {
  try {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    const requestUrl = new URL(req.url, "http://localhost");
    const routed = req.query?.route || requestUrl.searchParams.get("route");
    const path = routed ? "/api/" + String(routed) : requestUrl.pathname;
    if (path.startsWith("/api/")) return await api(req, res, path);
    if (!["GET", "HEAD"].includes(req.method)) fail(405, "Method not allowed.");
    let file = resolve(dist, "." + decodeURIComponent(path));
    if (!file.startsWith(dist + sep) && file !== dist)
      fail(404, "File not found.");
    if (!extname(file)) file = resolve(dist, "index.html");
    if (!statSync(file, { throwIfNoEntry: false })?.isFile())
      fail(404, "File not found.");
    res.setHeader(
      "Content-Type",
      types[extname(file)] || "application/octet-stream",
    );
    if (req.method === "HEAD") return res.end();
    createReadStream(file)
      .on("error", () => res.destroy())
      .pipe(res);
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent)
      json(
        res,
        { error: e.status ? e.message : "Unable to process this request." },
        e.status || 500,
      );
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const server = http.createServer(handleRequest);
  server.listen(
    Number(process.env.PORT || 3001),
    process.env.HOST || "127.0.0.1",
    () => {
      console.log(
        "Taskfolio API listening on " + JSON.stringify(server.address()),
      );
    },
  );
}
