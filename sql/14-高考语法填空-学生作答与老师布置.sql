-- 高考英语语法填空专题专用表（严格使用 gf_ 前缀隔离）；沿用现有 Supabase Auth 和 public.is_teacher()。
-- 在 Supabase Studio 的 SQL Editor 新建查询，完整复制并运行本文件。支持重复运行（幂等）。
-- 绝不修改、删除或干扰任何其他系统的表、词库、函数、策略或学生记录。

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.is_teacher()') is null then
    raise exception 'Existing public.is_teacher() is required';
  end if;
end $$;

-- 1. 学生名册（姓名缩写登记与最近活动）
create table if not exists public.gf_students (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9][A-Z0-9_-]{1,23}$'),
  created_at timestamptz not null default clock_timestamp(),
  last_active_at timestamptz not null default clock_timestamp()
);

-- 2. 老师布置的语法填空测试任务
create table if not exists public.gf_assignments (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 200),
  target_codes text[] not null check (coalesce(array_length(target_codes, 1), 0) >= 1),
  item_ids jsonb not null check (jsonb_typeof(item_ids) = 'array' and jsonb_array_length(item_ids) between 1 and 500),
  source_desc text not null default '' check (length(source_desc) <= 300),
  created_at timestamptz not null default clock_timestamp()
);

-- 3. 学生作答草稿与交卷记录（测试版 & 自我练习版）
create table if not exists public.gf_attempts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.gf_students(id) on delete cascade,
  assignment_id uuid references public.gf_assignments(id) on delete set null,
  mode text not null check (mode in ('test', 'practice')),
  title text not null check (length(btrim(title)) between 1 and 200),
  submission_code text not null default '' check (length(submission_code) <= 40),
  item_ids jsonb not null check (jsonb_typeof(item_ids) = 'array' and jsonb_array_length(item_ids) between 1 and 500),
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  status text not null default 'in_progress' check (status in ('in_progress', 'submitted')),
  answered_count integer not null default 0 check (answered_count >= 0),
  correct_count integer check (correct_count is null or correct_count >= 0),
  total_count integer not null check (total_count >= 1),
  started_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  submitted_at timestamptz
);

create unique index if not exists gf_attempts_student_assign_uidx
  on public.gf_attempts (student_id, assignment_id)
  where mode = 'test' and assignment_id is not null;

create index if not exists gf_attempts_student_updated_idx
  on public.gf_attempts (student_id, updated_at desc);

create index if not exists gf_attempts_updated_idx
  on public.gf_attempts (updated_at desc);

create index if not exists gf_assignments_created_idx
  on public.gf_assignments (created_at desc);

-- 4. 严格行级安全（RLS）：禁止匿名直接读写任何 gf_ 表，仅老师登录后可只读，写操作全部经由安全函数
alter table public.gf_students enable row level security;
alter table public.gf_assignments enable row level security;
alter table public.gf_attempts enable row level security;

revoke all on public.gf_students, public.gf_assignments, public.gf_attempts from public, anon, authenticated;
grant select on public.gf_students, public.gf_assignments, public.gf_attempts to authenticated;

drop policy if exists gf_teacher_read_students on public.gf_students;
create policy gf_teacher_read_students on public.gf_students
  for select to authenticated using (public.is_teacher());

drop policy if exists gf_teacher_read_assignments on public.gf_assignments;
create policy gf_teacher_read_assignments on public.gf_assignments
  for select to authenticated using (public.is_teacher());

drop policy if exists gf_teacher_read_attempts on public.gf_attempts;
create policy gf_teacher_read_attempts on public.gf_attempts
  for select to authenticated using (public.is_teacher());

-- 5. 内部辅助函数：校验老师权限 & 规范化学生缩写
create or replace function public.gf_require_teacher() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not coalesce(public.is_teacher(), false) then
    raise exception 'Teacher login required' using errcode = '42501';
  end if;
end $$;
revoke all on function public.gf_require_teacher() from public, anon;
grant execute on function public.gf_require_teacher() to authenticated;

create or replace function public.gf_normalize_code(p_raw text) returns text
language plpgsql immutable as $$
declare
  c text := upper(btrim(coalesce(p_raw, '')));
begin
  if c !~ '^[A-Z0-9][A-Z0-9_-]{1,23}$' then
    raise exception 'Invalid student code (use 2-24 letters/digits)';
  end if;
  return c;
end $$;
revoke all on function public.gf_normalize_code(text) from public;
grant execute on function public.gf_normalize_code(text) to anon, authenticated;

-- 6. 学生端 RPC：填缩写进入（自动建档 + 返回本人可见测试与作答记录，绝不泄露其他同学数据）
create or replace function public.gf_student_enter(p_code text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c text := public.gf_normalize_code(p_code);
  s public.gf_students;
  t timestamptz := clock_timestamp();
begin
  insert into public.gf_students (code, created_at, last_active_at)
  values (c, t, t)
  on conflict (code) do update set last_active_at = t
  returning * into s;

  return jsonb_build_object(
    'server_time', t,
    'student', jsonb_build_object(
      'id', s.id,
      'code', s.code,
      'created_at', s.created_at,
      'last_active_at', s.last_active_at
    ),
    'assignments', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id,
        'title', a.title,
        'target_codes', a.target_codes,
        'item_ids', a.item_ids,
        'source_desc', a.source_desc,
        'created_at', a.created_at
      ) order by a.created_at desc), '[]'::jsonb)
      from public.gf_assignments a
      where 'ALL' = any(a.target_codes) or c = any(a.target_codes)
    ),
    'attempts', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', att.id,
        'student_code', c,
        'assignment_id', att.assignment_id,
        'mode', att.mode,
        'title', att.title,
        'submission_code', att.submission_code,
        'item_ids', att.item_ids,
        'answers', att.answers,
        'status', att.status,
        'answered_count', att.answered_count,
        'correct_count', att.correct_count,
        'total_count', att.total_count,
        'started_at', att.started_at,
        'updated_at', att.updated_at,
        'submitted_at', att.submitted_at
      ) order by att.updated_at desc), '[]'::jsonb)
      from (
        select * from public.gf_attempts
        where student_id = s.id
        order by updated_at desc
        limit 200
      ) att
    )
  );
end $$;
revoke all on function public.gf_student_enter(text) from public;
grant execute on function public.gf_student_enter(text) to anon, authenticated;

-- 7. 学生端 RPC：开始或继续某份老师布置的测试（幂等）
create or replace function public.gf_student_start_test(p_code text, p_assignment_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c text := public.gf_normalize_code(p_code);
  s public.gf_students;
  a public.gf_assignments;
  att public.gf_attempts;
  t timestamptz := clock_timestamp();
begin
  if p_assignment_id is null then
    raise exception 'Assignment id is required';
  end if;

  insert into public.gf_students (code, created_at, last_active_at)
  values (c, t, t)
  on conflict (code) do update set last_active_at = t
  returning * into s;

  select * into a from public.gf_assignments where id = p_assignment_id;
  if not found then
    raise exception 'Assignment not found';
  end if;
  if not ('ALL' = any(a.target_codes) or c = any(a.target_codes)) then
    raise exception 'Assignment is not assigned to this student' using errcode = '42501';
  end if;

  select * into att from public.gf_attempts
  where student_id = s.id and assignment_id = a.id and mode = 'test';

  if not found then
    insert into public.gf_attempts (
      student_id, assignment_id, mode, title, item_ids, answers, status,
      answered_count, total_count, started_at, updated_at
    ) values (
      s.id, a.id, 'test', a.title, a.item_ids, '{}'::jsonb, 'in_progress',
      0, jsonb_array_length(a.item_ids), t, t
    )
    on conflict (student_id, assignment_id) where (mode = 'test' and assignment_id is not null)
    do update set updated_at = public.gf_attempts.updated_at
    returning * into att;
  end if;

  return jsonb_build_object(
    'id', att.id,
    'student_code', c,
    'assignment_id', att.assignment_id,
    'mode', att.mode,
    'title', att.title,
    'submission_code', att.submission_code,
    'item_ids', att.item_ids,
    'answers', att.answers,
    'status', att.status,
    'answered_count', att.answered_count,
    'correct_count', att.correct_count,
    'total_count', att.total_count,
    'started_at', att.started_at,
    'updated_at', att.updated_at,
    'submitted_at', att.submitted_at
  );
end $$;
revoke all on function public.gf_student_start_test(text, uuid) from public;
grant execute on function public.gf_student_start_test(text, uuid) to anon, authenticated;

-- 8. 学生端 RPC：新建一次自我练习（盲测）
create or replace function public.gf_student_start_practice(p_code text, p_title text, p_item_ids jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c text := public.gf_normalize_code(p_code);
  s public.gf_students;
  att public.gf_attempts;
  t timestamptz := clock_timestamp();
  clean_title text := btrim(coalesce(p_title, ''));
begin
  if p_item_ids is null or jsonb_typeof(p_item_ids) <> 'array' or jsonb_array_length(p_item_ids) < 1 or jsonb_array_length(p_item_ids) > 500 then
    raise exception 'Invalid practice item_ids';
  end if;
  if clean_title = '' then
    clean_title := '自我练习（' || jsonb_array_length(p_item_ids) || ' 题）';
  end if;

  insert into public.gf_students (code, created_at, last_active_at)
  values (c, t, t)
  on conflict (code) do update set last_active_at = t
  returning * into s;

  insert into public.gf_attempts (
    student_id, assignment_id, mode, title, item_ids, answers, status,
    answered_count, total_count, started_at, updated_at
  ) values (
    s.id, null, 'practice', left(clean_title, 200), p_item_ids, '{}'::jsonb, 'in_progress',
    0, jsonb_array_length(p_item_ids), t, t
  ) returning * into att;

  return jsonb_build_object(
    'id', att.id,
    'student_code', c,
    'assignment_id', att.assignment_id,
    'mode', att.mode,
    'title', att.title,
    'submission_code', att.submission_code,
    'item_ids', att.item_ids,
    'answers', att.answers,
    'status', att.status,
    'answered_count', att.answered_count,
    'correct_count', att.correct_count,
    'total_count', att.total_count,
    'started_at', att.started_at,
    'updated_at', att.updated_at,
    'submitted_at', att.submitted_at
  );
end $$;
revoke all on function public.gf_student_start_practice(text, text, jsonb) from public;
grant execute on function public.gf_student_start_practice(text, text, jsonb) to anon, authenticated;

-- 9. 学生端 RPC：实时保存作答草稿（老师端立即可见「作答中 X/Y 题」）
create or replace function public.gf_student_save_draft(
  p_code text,
  p_attempt_id uuid,
  p_answers jsonb,
  p_answered_count integer
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c text := public.gf_normalize_code(p_code);
  s public.gf_students;
  att public.gf_attempts;
  t timestamptz := clock_timestamp();
begin
  if p_attempt_id is null or p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'Invalid draft payload';
  end if;

  select * into s from public.gf_students where code = c;
  if not found then
    raise exception 'Student not found' using errcode = '42501';
  end if;

  select * into att from public.gf_attempts
  where id = p_attempt_id and student_id = s.id for update;
  if not found then
    raise exception 'Attempt not found' using errcode = '42501';
  end if;

  if att.status = 'submitted' then
    return jsonb_build_object('id', att.id, 'status', att.status, 'saved', false);
  end if;

  update public.gf_attempts
  set answers = p_answers,
      answered_count = greatest(0, least(att.total_count, coalesce(p_answered_count, 0))),
      updated_at = t
  where id = att.id
  returning * into att;

  update public.gf_students set last_active_at = t where id = s.id;

  return jsonb_build_object(
    'id', att.id,
    'status', att.status,
    'answered_count', att.answered_count,
    'updated_at', att.updated_at,
    'saved', true
  );
end $$;
revoke all on function public.gf_student_save_draft(text, uuid, jsonb, integer) from public;
grant execute on function public.gf_student_save_draft(text, uuid, jsonb, integer) to anon, authenticated;

-- 10. 学生端 RPC：交卷定稿（幂等，若已交卷则直接返回原回执）
create or replace function public.gf_student_submit_attempt(
  p_code text,
  p_attempt_id uuid,
  p_answers jsonb,
  p_answered_count integer,
  p_correct_count integer,
  p_submission_code text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c text := public.gf_normalize_code(p_code);
  s public.gf_students;
  att public.gf_attempts;
  t timestamptz := clock_timestamp();
begin
  if p_attempt_id is null or p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'Invalid submission payload';
  end if;

  select * into s from public.gf_students where code = c;
  if not found then
    raise exception 'Student not found' using errcode = '42501';
  end if;

  select * into att from public.gf_attempts
  where id = p_attempt_id and student_id = s.id for update;
  if not found then
    raise exception 'Attempt not found' using errcode = '42501';
  end if;

  if att.status <> 'submitted' then
    update public.gf_attempts
    set answers = p_answers,
        answered_count = greatest(0, least(att.total_count, coalesce(p_answered_count, 0))),
        correct_count = greatest(0, least(att.total_count, coalesce(p_correct_count, 0))),
        submission_code = left(btrim(coalesce(p_submission_code, '')), 40),
        status = 'submitted',
        updated_at = t,
        submitted_at = t
    where id = att.id
    returning * into att;

    update public.gf_students set last_active_at = t where id = s.id;
  end if;

  return jsonb_build_object(
    'id', att.id,
    'student_code', c,
    'assignment_id', att.assignment_id,
    'mode', att.mode,
    'title', att.title,
    'submission_code', att.submission_code,
    'item_ids', att.item_ids,
    'answers', att.answers,
    'status', att.status,
    'answered_count', att.answered_count,
    'correct_count', att.correct_count,
    'total_count', att.total_count,
    'started_at', att.started_at,
    'updated_at', att.updated_at,
    'submitted_at', att.submitted_at
  );
end $$;
revoke all on function public.gf_student_submit_attempt(text, uuid, jsonb, integer, integer, text) from public;
grant execute on function public.gf_student_submit_attempt(text, uuid, jsonb, integer, integer, text) to anon, authenticated;

-- 11. 老师端 RPC：读取完整看板（全部学生、测试布置、最近 2000 条作答记录与原答）
create or replace function public.gf_teacher_overview()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t timestamptz := clock_timestamp();
begin
  perform public.gf_require_teacher();

  return jsonb_build_object(
    'server_time', t,
    'students', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id,
        'code', s.code,
        'created_at', s.created_at,
        'last_active_at', s.last_active_at
      ) order by s.last_active_at desc, s.code asc), '[]'::jsonb)
      from public.gf_students s
    ),
    'assignments', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id,
        'title', a.title,
        'target_codes', a.target_codes,
        'item_ids', a.item_ids,
        'source_desc', a.source_desc,
        'created_at', a.created_at
      ) order by a.created_at desc), '[]'::jsonb)
      from public.gf_assignments a
    ),
    'attempts', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', x.id,
        'student_id', x.student_id,
        'student_code', x.student_code,
        'assignment_id', x.assignment_id,
        'mode', x.mode,
        'title', x.title,
        'submission_code', x.submission_code,
        'item_ids', x.item_ids,
        'answers', x.answers,
        'status', x.status,
        'answered_count', x.answered_count,
        'correct_count', x.correct_count,
        'total_count', x.total_count,
        'started_at', x.started_at,
        'updated_at', x.updated_at,
        'submitted_at', x.submitted_at
      ) order by x.updated_at desc), '[]'::jsonb)
      from (
        select att.*, s.code as student_code
        from public.gf_attempts att
        join public.gf_students s on s.id = att.student_id
        order by att.updated_at desc
        limit 2000
      ) x
    )
  );
end $$;
revoke all on function public.gf_teacher_overview() from public, anon;
grant execute on function public.gf_teacher_overview() to authenticated;

-- 12. 老师端 RPC：布置新测试（自动为新缩写建档）
create or replace function public.gf_teacher_create_assignment(
  p_title text,
  p_target_codes text[],
  p_item_ids jsonb,
  p_source_desc text default ''
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  clean_title text := btrim(coalesce(p_title, ''));
  cleaned_codes text[] := '{}'::text[];
  raw_c text;
  norm_c text;
  a public.gf_assignments;
  t timestamptz := clock_timestamp();
begin
  perform public.gf_require_teacher();

  if clean_title = '' or length(clean_title) > 200 then
    raise exception 'Invalid assignment title';
  end if;
  if p_item_ids is null or jsonb_typeof(p_item_ids) <> 'array' or jsonb_array_length(p_item_ids) < 1 or jsonb_array_length(p_item_ids) > 500 then
    raise exception 'Invalid item_ids array';
  end if;

  if p_target_codes is not null then
    foreach raw_c in array p_target_codes loop
      norm_c := upper(btrim(coalesce(raw_c, '')));
      if norm_c = '' then
        continue;
      end if;
      if norm_c = 'ALL' then
        cleaned_codes := array['ALL'];
        exit;
      end if;
      norm_c := public.gf_normalize_code(norm_c);
      if not (norm_c = any(cleaned_codes)) then
        cleaned_codes := array_append(cleaned_codes, norm_c);
        insert into public.gf_students (code, created_at, last_active_at)
        values (norm_c, t, t)
        on conflict (code) do nothing;
      end if;
    end loop;
  end if;

  if coalesce(array_length(cleaned_codes, 1), 0) = 0 then
    cleaned_codes := array['ALL'];
  end if;

  insert into public.gf_assignments (title, target_codes, item_ids, source_desc, created_at)
  values (clean_title, cleaned_codes, p_item_ids, left(coalesce(p_source_desc, ''), 300), t)
  returning * into a;

  return jsonb_build_object(
    'id', a.id,
    'title', a.title,
    'target_codes', a.target_codes,
    'item_ids', a.item_ids,
    'source_desc', a.source_desc,
    'created_at', a.created_at
  );
end $$;
revoke all on function public.gf_teacher_create_assignment(text, text[], jsonb, text) from public, anon;
grant execute on function public.gf_teacher_create_assignment(text, text[], jsonb, text) to authenticated;

-- 13. 老师端 RPC：撤销/删除某份测试布置（已提交的学生答卷保留）
create or replace function public.gf_teacher_delete_assignment(p_assignment_id uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.gf_require_teacher();
  delete from public.gf_assignments where id = p_assignment_id;
  return found;
end $$;
revoke all on function public.gf_teacher_delete_assignment(uuid) from public, anon;
grant execute on function public.gf_teacher_delete_assignment(uuid) to authenticated;

-- 14. 老师端 RPC：删除本专题下的某位学生及记录（需输入完整缩写确认，绝不触碰其他项目数据）
create or replace function public.gf_teacher_delete_student(p_student_id uuid, p_confirm_code text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.gf_students;
  n_attempts integer;
begin
  perform public.gf_require_teacher();
  select * into s from public.gf_students where id = p_student_id for update;
  if not found then
    raise exception 'Student not found';
  end if;
  if upper(btrim(coalesce(p_confirm_code, ''))) <> s.code then
    raise exception 'Confirmation must match the complete student code';
  end if;

  select count(*) into n_attempts from public.gf_attempts where student_id = s.id;

  -- 从定向布置的 target_codes 中移除该生缩写（保留其余同学或 ALL）
  update public.gf_assignments
  set target_codes = array_remove(target_codes, s.code)
  where s.code = any(target_codes) and array_length(array_remove(target_codes, s.code), 1) >= 1;

  delete from public.gf_students where id = s.id;

  return jsonb_build_object('deleted', true, 'code', s.code, 'attempts_deleted', n_attempts);
end $$;
revoke all on function public.gf_teacher_delete_student(uuid, text) from public, anon;
grant execute on function public.gf_teacher_delete_student(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;

select 'gf grammar cloze database setup complete' as status;
