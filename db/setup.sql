-- הגדרת המאגר של יחדיו אירועים: תיקי לקוחות, ונעילה של האפליקציה הראשית.
--   קוד צוות    פותח את האפליקציה הראשית (מלאי, אירועים, סידור עבודה).
--   קוד מנהלים  פותח גם את תיקי הלקוחות.
--   קישור לזוג  פותח תיק אחד בלבד, ולא נותן גישה לשום דבר אחר.
-- אפשר להריץ שוב: שום נתון לא נמחק, והקודים מתחלפים למה שכתוב כאן.

-- ▼▼▼ רק כאן משנים: כותבים קוד במקום המילים שבין הגרשיים, 8 תווים לפחות ▼▼▼
select set_config('yahdav.staff',   'לכתוב כאן קוד צוות',   false),
       set_config('yahdav.manager', 'לכתוב כאן קוד מנהלים', false);
-- ▲▲▲ מכאן והלאה לא משנים כלום ▲▲▲

do $$
declare a text := current_setting('yahdav.staff'); b text := current_setting('yahdav.manager');
begin
  if a like 'לכתוב כאן%' or b like 'לכתוב כאן%' or length(a) < 8 or length(b) < 8 then
    raise exception 'צריך לכתוב למעלה קוד צוות וקוד מנהלים, 8 תווים לפחות בכל אחד, ואז להריץ שוב';
  end if;
  if a = b then raise exception 'קוד הצוות וקוד המנהלים צריכים להיות שונים'; end if;
end $$;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.client_files (
  id text primary key,
  token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.app_codes (
  role text primary key check (role in ('staff', 'manager')),
  code_hash text not null
);
drop table if exists public.client_admin;
alter table public.client_files enable row level security;
alter table public.app_codes enable row level security;
revoke all on public.client_files, public.app_codes from public, anon, authenticated;

create or replace function public.cf_check(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.app_codes a where a.role = 'manager' and a.code_hash = extensions.crypt(coalesce(p_code, ''), a.code_hash)) then
    raise exception 'bad_code';
  end if;
end $$;

create or replace function public.cf_ready() returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.app_codes) $$;

create or replace function public.cf_list(p_code text) returns table (id text, token text, data jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.cf_check(p_code);
  return query select f.id, f.token, f.data from public.client_files f;
end $$;

create or replace function public.cf_save(p_code text, p_id text, p_patch jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  perform public.cf_check(p_code);
  if jsonb_typeof(p_patch) is distinct from 'object' or length(p_patch::text) > 300000 or length(coalesce(p_id, '')) not between 8 and 80 then
    raise exception 'bad_data';
  end if;
  insert into public.client_files as f (id, data) values (p_id, p_patch)
  on conflict (id) do update set data = f.data || excluded.data, updated_at = now()
  returning f.token into t;
  return t;
end $$;

create or replace function public.cf_delete(p_code text, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.cf_check(p_code);
  delete from public.client_files f where f.id = p_id;
end $$;

-- מה שהזוג רשאי לשנות. כל שאר השדות (כמויות, הערות למטבח) לא נשלחים אליו ולא נשמרים ממנו.
create or replace function public.cf_couple_keys() returns text[]
language sql immutable set search_path = '' as $$
  select array['pick','vr','desm','veg','mnote','lin','flax','times','seat','per','snote','ex','note','done','plan'] $$;

create or replace function public.cf_get(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(f.data) e
          where e.key = any (public.cf_couple_keys() || array['names','date','place','guests','phone','phone2']))
  from public.client_files f where f.token = p_token $$;

create or replace function public.cf_put(p_token text, p_patch jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare cur jsonb; clean jsonb;
begin
  select f.data into cur from public.client_files f where f.token = p_token for update;
  if not found then raise exception 'bad_link'; end if;
  if coalesce(cur ->> 'done', '') <> '' then raise exception 'locked'; end if;
  if jsonb_typeof(p_patch) is distinct from 'object' or length(p_patch::text) > 200000 then raise exception 'bad_data'; end if;
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into clean from jsonb_each(p_patch) e where e.key = any (public.cf_couple_keys());
  update public.client_files f set data = f.data || clean, updated_at = now() where f.token = p_token;
end $$;

revoke all on function public.cf_check(text), public.cf_couple_keys(), public.cf_ready(), public.cf_list(text), public.cf_save(text, text, jsonb),
  public.cf_delete(text, text), public.cf_get(text), public.cf_put(text, jsonb) from public, anon, authenticated;
grant execute on function public.cf_ready(), public.cf_list(text), public.cf_save(text, text, jsonb),
  public.cf_delete(text, text), public.cf_get(text), public.cf_put(text, jsonb) to anon, authenticated;

-- ---- האפליקציה הראשית: הטבלה docs נסגרת, ונפתחת רק עם קוד צוות או קוד מנהלים ----
create or replace function public.app_open(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_codes a where a.code_hash = extensions.crypt(coalesce(p_code, ''), a.code_hash)) $$;

create or replace function public.app_pull(p_code text, p_after timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_open(p_code) then raise exception 'bad_code'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('col', x.col, 'id', x.id, 'data', x.data, 'updated_at', x.updated_at) order by x.updated_at), '[]'::jsonb)
          from (select d.col, d.id, d.data, d.updated_at from public.docs d where d.updated_at > p_after order by d.updated_at limit 1000) x);
end $$;

create or replace function public.app_push(p_code text, p_col text, p_id text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.app_open(p_code) then raise exception 'bad_code'; end if;
  insert into public.docs as d (col, id, data, updated_at) values (p_col, p_id, p_data, clock_timestamp())
  on conflict (col, id) do update set data = excluded.data, updated_at = excluded.updated_at;
end $$;

revoke all on function public.app_open(text), public.app_pull(text, timestamptz), public.app_push(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.app_open(text), public.app_pull(text, timestamptz), public.app_push(text, text, text, jsonb) to anon, authenticated;

-- סיכומי האירועים ביומן, גם עם קוד צוות (אותו קוד כמו ב-summary.sql)
create or replace function public.cf_summary(p_code text) returns table (id text, data jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_open(p_code) then raise exception 'bad_code'; end if;
  return query select f.id, (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(f.data) e
    where e.key = any (public.cf_couple_keys() || array['names','date','place','guests'])) from public.client_files f;
end $$;
revoke all on function public.cf_summary(text) from public, anon, authenticated;
grant execute on function public.cf_summary(text) to anon, authenticated;

insert into public.app_codes (role, code_hash)
select c.role, extensions.crypt(c.code, extensions.gen_salt('bf', 8))
from (values ('staff', current_setting('yahdav.staff')), ('manager', current_setting('yahdav.manager'))) c(role, code)
on conflict (role) do update set code_hash = excluded.code_hash;

-- בדיקה לפני הנעילה: אם קריאה או כתיבה עם הקוד לא עובדות, הכול נעצר כאן והאפליקציה נשארת פתוחה.
do $$
begin
  perform public.app_push(current_setting('yahdav.staff'), '_check', 'setup', '{"ok": true}'::jsonb);
  if jsonb_array_length(public.app_pull(current_setting('yahdav.staff'), now() - interval '1 minute')) = 0 then raise exception 'הבדיקה נכשלה, האפליקציה לא ננעלה'; end if;
  delete from public.docs where col = '_check';
end $$;
revoke all on public.docs from public, anon, authenticated;
-- ביטול הנעילה של האפליקציה הראשית, אם צריך:
--   grant select, insert, update, delete on public.docs to anon, authenticated;

notify pgrst, 'reload schema';
