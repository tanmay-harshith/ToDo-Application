import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

/** Supply a fetch(Request) implementation for Worker, Miniflare or HTTP testing. */
export async function runContract(
  dispatch = fetch,
  baseUrl = "http://localhost",
) {
  const runId = randomUUID();
  const host = {},
    member = {},
    outsider = {};
  const accounts = [host, member, outsider];
  const password = "Test-account-" + runId;
  async function request(account, method, path, payload, expected = 200) {
    const headers = { "Content-Type": "application/json" };
    if (account.cookie) headers.Cookie = account.cookie;
    const response = await dispatch(
      new Request(new URL("/api/" + path, baseUrl), {
        method,
        headers,
        body: JSON.stringify(payload),
      }),
    );
    const data = await response.json();
    const cookie = response.headers.get("set-cookie");
    if (cookie) account.cookie = cookie.split(";")[0];
    const valid =
      expected === "success" ? response.ok : response.status === expected;
    assert.ok(
      valid,
      method +
        " " +
        path +
        " returned " +
        response.status +
        " (" +
        JSON.stringify(data) +
        ")",
    );
    return data;
  }
  const state = (account) => request(account, "GET", "state");
  const post = (account, path, payload, expected = "success") =>
    request(account, "POST", path, payload, expected);
  const patch = (account, id, payload, expected = "success") =>
    request(account, "PATCH", "tasks/" + id, payload, expected);
  assert.equal((await state({})).user, null);
  for (const [index, account] of accounts.entries()) {
    account.email = "contract-" + index + "-" + runId + "@example.invalid";
    await post(account, "auth/register", {
      email: account.email,
      password,
      name: "Member " + index,
    });
    const { user } = await state(account);
    assert.equal(user.email, account.email);
    account.id = user.id;
  }
  const {id:goalId} = await post(host,"tasks",{title:"Interview preparation",ongoing:true,dueDate:""});
  const goalPath = "tasks/"+goalId+"/checkins";
  const goalDay = new Date().toISOString().slice(0,10);
  await post(host,goalPath,{day:goalDay,minutes:25,note:"Arrays"});
  await post(host,goalPath,{day:goalDay,minutes:40,note:"Arrays and sorting"});
  let goal = (await state(host)).tasks.find(t=>t.id===goalId);
  assert.equal(goal.ongoing,true);
  assert.equal(goal.completed,false);
  assert.equal(goal.dueDate,"");
  assert.equal(goal.checkins.length,1);
  assert.equal(goal.checkins[0].minutes,40);
  await post(outsider,goalPath,{day:goalDay,minutes:20},404);
  await post(host,goalPath,{day:goalDay,minutes:0},400);
  await patch(host,goalId,{completed:true});
  await post(host,goalPath,{day:goalDay,minutes:20},400);
  await patch(host,goalId,{completed:false});
  assert.equal((await state(host)).tasks.find(t=>t.id===goalId).checkins.length,1);
  await request(host,"DELETE","tasks/"+goalId,undefined,200);
  const { id: teamId } = await post(host, "teams", { name: "Contract Team" });
  const { token } = await post(host, "teams/" + teamId + "/invites", {
    email: member.email,
  });
  await post(outsider, "invites/accept", { token }, 403);
  await post(member, "invites/accept", { token });
  await post(member, "invites/accept", { token }, 404);
  await post(
    member,
    "teams/" + teamId + "/invites",
    { email: outsider.email },
    403,
  );
  const { id: personal } = await post(host, "tasks", {
    title: "Private task",
    dueDate: "2026-11-30",
  });
  const { id: shared } = await post(host, "tasks", {
    title: "Shared task",
    description: "Retain details",
    dueDate: "2026-12-01",
    teamId,
    project: "Launch",
    subtasks: [{ title: "Scope", done: false }],
  });
  await post(
    member,
    "tasks/" + personal + "/comments",
    { text: "Hidden" },
    404,
  );
  await patch(outsider, shared, { completed: true }, 404);
  await patch(member, shared, { completed: true }, 403);
  await post(member, "tasks/" + shared + "/comments", { text: "Reviewed" });
  await patch(host, shared, { assigneeId: member.id });
  await patch(member, shared, { completed: true });
  const visible = await state(member);
  assert.equal(visible.tasks.length, 1);
  assert.equal(visible.teams[0].members.length, 2);
  const task = visible.tasks[0];
  assert.equal(task.completed, true);
  assert.equal(task.id, shared);
  assert.equal(task.project, "Launch");
  assert.equal(task.description, "Retain details");
  assert.equal(task.dueDate, "2026-12-01");
  assert.equal(task.comments[0].text, "Reviewed");
  assert.equal(task.comments[0].authorId, member.id);
  assert.equal(task.subtasks[0].title, "Scope");
  assert.equal((await state(outsider)).tasks.length, 0);
  const previousCookie = host.cookie;
  await post(host, "auth/logout", {});
  assert.equal((await state({ cookie: previousCookie })).user, null);
  await post(host, "auth/login", { email: host.email, password: "Wrong" }, 401);
  await post(host, "auth/login", { email: host.email, password });
  assert.equal((await state(host)).tasks.length, 2);
  await request(host, "DELETE", "tasks/" + shared, undefined, "success");
  assert.equal((await state(member)).tasks.length, 0);
}

// Dispatch the same Request objects through Node's production handler without a listening socket.
async function runNodeContract() {
  const directory = await mkdtemp(join(tmpdir(), "taskfolio-contract-"));
  process.env.DATABASE_PATH = join(directory, "test.sqlite");
  try {
    const { handleRequest } = await import("../server/index.mjs");
    await runContract(async (request) => {
      const bytes = Buffer.from(await request.arrayBuffer());
      const req = Readable.from(bytes.length ? [bytes] : []);
      Object.assign(req, {
        method: request.method,
        url: new URL(request.url).pathname,
        socket: { remoteAddress: "contract-test" },
        headers: Object.fromEntries(request.headers),
      });
      const headers = new Headers();
      let status = 200,
        body;
      await handleRequest(req, {
        setHeader(key, value) {
          headers.set(key, value);
        },
        writeHead(code, entries) {
          status = code;
          for (const [key, value] of Object.entries(entries || {}))
            headers.set(key, value);
        },
        end(value) {
          body = value;
        },
      });
      return new Response(body, { status, headers });
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (process.env.TEST_BASE_URL)
    await runContract(fetch, process.env.TEST_BASE_URL);
  else await runNodeContract();
  console.log(
    "Passed account, session, team, authorization, task and comment contracts.",
  );
}
