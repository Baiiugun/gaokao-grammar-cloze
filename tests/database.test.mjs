import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const sqlPath = path.join(repoRoot, "sql", "14-高考语法填空-学生作答与老师布置.sql");

// Load PGlite from sibling irregular-verbs node_modules if available locally
const siblingPglite = path.resolve(repoRoot, "..", "irregular-verbs-study-and-practice", "node_modules", "@electric-sql", "pglite", "dist", "index.js");
const { PGlite } = await import(siblingPglite);

const sqlText = fs.readFileSync(sqlPath, "utf8");

// Basic parentheses & quote balance check
let paren = 0;
for (const ch of sqlText) {
  if (ch === "(") paren++;
  else if (ch === ")") paren--;
  assert.ok(paren >= 0, "Unbalanced closing parenthesis in SQL");
}
assert.equal(paren, 0, "Unbalanced parentheses in SQL");

const db = new PGlite();

// Simulate existing Supabase environment + another unrelated project's table
await db.exec(`
  create schema if not exists auth;
  create role anon nologin;
  create role authenticated nologin;
  create table public.other_project_vocab (id serial primary key, word text not null);
  insert into public.other_project_vocab (word) values ('untouched_word');

  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
  $$;

  create or replace function public.is_teacher() returns boolean language sql stable as $$
    select current_setting('request.jwt.claim.is_teacher', true) = 'true';
  $$;
`);

// 1. Run SQL twice to prove idempotency
await db.exec(sqlText);
await db.exec(sqlText);
console.log("PASS 1: SQL executed twice cleanly (idempotent)");

// 2. Verify unrelated table is completely untouched
const otherRes = await db.query("select word from public.other_project_vocab");
assert.deepEqual(otherRes.rows, [{ word: "untouched_word" }]);
console.log("PASS 2: Unrelated project table completely untouched");

// Helper to run as anon / non-teacher / teacher
async function asRole(role, claims, fn) {
  await db.exec("begin");
  try {
    await db.exec(`set local role ${role}`);
    await db.exec(`select set_config('request.jwt.claim.sub', '${claims.sub || ""}', true)`);
    await db.exec(`select set_config('request.jwt.claim.is_teacher', '${claims.is_teacher ? "true" : "false"}', true)`);
    const out = await fn();
    await db.exec("commit");
    return out;
  } catch (e) {
    await db.exec("rollback");
    throw e;
  }
}

const TEACHER_UUID = "11111111-1111-1111-1111-111111111111";
const OTHER_USER_UUID = "22222222-2222-2222-2222-222222222222";

// 3. Anon cannot direct-select tables or call teacher RPCs
await assert.rejects(
  () => asRole("anon", {}, () => db.query("select * from public.gf_students")),
  /permission denied/i
);
await assert.rejects(
  () => asRole("anon", {}, () => db.query("select public.gf_teacher_overview()")),
  /permission denied/i
);
console.log("PASS 3: Anonymous direct table read & teacher RPC denied");

// 4. Non-teacher authenticated user cannot call teacher RPCs
await assert.rejects(
  () => asRole("authenticated", { sub: OTHER_USER_UUID, is_teacher: false }, () => db.query("select public.gf_teacher_overview()")),
  /Teacher login required/i
);
console.log("PASS 4: Non-teacher authenticated user rejected");

// 5. Student LXM registers via anon RPC
const enterRes = await asRole("anon", {}, () =>
  db.query("select public.gf_student_enter('lxm') as data")
);
assert.equal(enterRes.rows[0].data.student.code, "LXM");
assert.equal(enterRes.rows[0].data.assignments.length, 0);
console.log("PASS 5: Student registration normalizes code to LXM");

// 6. Teacher creates assignment targeting LXM and new student WXY
const createRes = await asRole("authenticated", { sub: TEACHER_UUID, is_teacher: true }, () =>
  db.query(
    "select public.gf_teacher_create_assignment($1, $2::text[], $3::jsonb, $4) as data",
    ["动词专项抽查", ["LXM", "wxy"], JSON.stringify(["real_01_2014_01", "real_01_2014_05"]), "真题2题"]
  )
);
const assignId = createRes.rows[0].data.id;
assert.ok(assignId);
assert.deepEqual(createRes.rows[0].data.target_codes, ["LXM", "WXY"]);
console.log("PASS 6: Teacher assignment auto-registers WXY and saves task");

// 7. Student BYG (not assigned) cannot start LXM/WXY's private test
await asRole("anon", {}, () => db.query("select public.gf_student_enter('BYG')"));
await assert.rejects(
  () => asRole("anon", {}, () => db.query("select public.gf_student_start_test('BYG', $1::uuid)", [assignId])),
  /not assigned/i
);
console.log("PASS 7: Unassigned student blocked from starting targeted test");

// 8. Student LXM starts test, saves draft, submits (idempotent), cannot be overwritten by BYG
const startRes = await asRole("anon", {}, () =>
  db.query("select public.gf_student_start_test('LXM', $1::uuid) as data", [assignId])
);
const attId = startRes.rows[0].data.id;
const startRes2 = await asRole("anon", {}, () =>
  db.query("select public.gf_student_start_test('LXM', $1::uuid) as data", [assignId])
);
assert.equal(startRes2.rows[0].data.id, attId, "Starting same test twice must be idempotent");

await assert.rejects(
  () => asRole("anon", {}, () =>
    db.query("select public.gf_student_save_draft('BYG', $1::uuid, $2::jsonb, 1)", [attId, JSON.stringify({ real_01_2014_01: "hack" })])
  ),
  /Attempt not found/i
);

const draftRes = await asRole("anon", {}, () =>
  db.query("select public.gf_student_save_draft('LXM', $1::uuid, $2::jsonb, 1) as data", [attId, JSON.stringify({ real_01_2014_01: "was" })])
);
assert.equal(draftRes.rows[0].data.saved, true);
assert.equal(draftRes.rows[0].data.answered_count, 1);

const subRes = await asRole("anon", {}, () =>
  db.query(
    "select public.gf_student_submit_attempt('LXM', $1::uuid, $2::jsonb, 2, 2, 'LXM12122330') as data",
    [attId, JSON.stringify({ real_01_2014_01: "was", real_01_2014_05: "to reduce" })]
  )
);
assert.equal(subRes.rows[0].data.status, "submitted");
assert.equal(subRes.rows[0].data.correct_count, 2);

// Draft save after submit does not modify submitted attempt
const afterSub = await asRole("anon", {}, () =>
  db.query("select public.gf_student_save_draft('LXM', $1::uuid, $2::jsonb, 0) as data", [attId, JSON.stringify({})])
);
assert.equal(afterSub.rows[0].data.saved, false);
console.log("PASS 8: Test lifecycle, isolation, draft lock after submit passed");

// 9. Self-practice attempt works cleanly
const pracRes = await asRole("anon", {}, () =>
  db.query("select public.gf_student_start_practice('LXM', '自我练习（2 题）', $1::jsonb) as data", [JSON.stringify(["mock_01_01", "mock_01_02"])])
);
assert.equal(pracRes.rows[0].data.mode, "practice");
console.log("PASS 9: Self-practice attempt creation passed");

// 10. Teacher overview sees all students, assignments, and attempts; delete student requires exact match
const ovRes = await asRole("authenticated", { sub: TEACHER_UUID, is_teacher: true }, () =>
  db.query("select public.gf_teacher_overview() as data")
);
assert.equal(ovRes.rows[0].data.students.length, 3);
assert.equal(ovRes.rows[0].data.attempts.length, 2);

const lxmStu = ovRes.rows[0].data.students.find(s => s.code === "LXM");
await assert.rejects(
  () => asRole("authenticated", { sub: TEACHER_UUID, is_teacher: true }, () =>
    db.query("select public.gf_teacher_delete_student($1::uuid, 'WRONG')", [lxmStu.id])
  ),
  /Confirmation must match/i
);
const delRes = await asRole("authenticated", { sub: TEACHER_UUID, is_teacher: true }, () =>
  db.query("select public.gf_teacher_delete_student($1::uuid, 'lxm') as data", [lxmStu.id])
);
assert.equal(delRes.rows[0].data.deleted, true);
assert.equal(delRes.rows[0].data.attempts_deleted, 2);
console.log("PASS 10: Teacher overview & confirmed student delete passed");

// 11. Final check: unrelated table still intact
const otherRes2 = await db.query("select word from public.other_project_vocab");
assert.deepEqual(otherRes2.rows, [{ word: "untouched_word" }]);
console.log("ALL 11 POSTGRESQL DATABASE ISOLATION & SECURITY TESTS PASSED!");
await db.close();
