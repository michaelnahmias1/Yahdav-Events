-- תיקי לקוחות: טבלה סגורה, שנפתחת רק דרך הפונקציות שכאן.
-- מנהל נכנס עם קוד. זוג נכנס עם הקישור שלו, ורואה תיק אחד בלבד.
-- אפשר להריץ שוב: התיקים נשארים, והקוד מתחלף לקוד שכתוב למטה.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.client_files (
  id text primary key,
  token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.client_admin (
  one boolean primary key default true check (one),
  code_hash text not null
);
alter table public.client_files enable row level security;
alter table public.client_admin enable row level security;
revoke all on public.client_files, public.client_admin from public, anon, authenticated;

create or replace function public.cf_check(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.client_admin a where a.code_hash = extensions.crypt(coalesce(p_code, ''), a.code_hash)) then
    raise exception 'bad_code';
  end if;
end $$;

create or replace function public.cf_ready() returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.client_admin) $$;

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

-- ▼▼▼ כאן בוחרים קוד מנהלים: מוחקים את המילים שבין הגרשיים וכותבים קוד של 8 תווים לפחות ▼▼▼
do $$
declare code text := 'לכתוב כאן קוד';
begin
  if code = 'לכתוב כאן ' || 'קוד' or length(code) < 8 then
    raise exception 'צריך לכתוב קוד מנהלים של 8 תווים לפחות, ואז להריץ שוב';
  end if;
  insert into public.client_admin (one, code_hash) values (true, extensions.crypt(code, extensions.gen_salt('bf', 10)))
  on conflict (one) do update set code_hash = excluded.code_hash;
end $$;

notify pgrst, 'reload schema';
