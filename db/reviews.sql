-- הודעת התודה וההמלצות של יחדיו אירועים.
-- מדביקים ומריצים פעם אחת. אין כאן מה לשנות, ושום נתון או קוד קיים לא משתנה.
-- המשפחה מקבלת קישור לעמוד המלצה בלבד: הוא מחזיר רק את השמות שלה, ומאפשר לשלוח המלצה פעם אחת.
create table if not exists public.client_reviews (
  file_id text primary key,
  token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  names text not null default '',
  event_date text not null default '',
  data jsonb,
  sent_at timestamptz
);
create table if not exists public.client_texts (id text primary key, body text not null);
alter table public.client_reviews enable row level security;
alter table public.client_texts enable row level security;
revoke all on public.client_reviews, public.client_texts from public, anon, authenticated;

-- למנהלים: הנוסח הקבוע וההמלצות שהתקבלו
create or replace function public.rv_list(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.cf_check(p_code);
  return jsonb_build_object(
    'msg', coalesce((select t.body from public.client_texts t where t.id = 'thanks'), ''),
    'list', (select coalesce(jsonb_agg(jsonb_build_object('id', r.file_id, 'names', r.names, 'date', r.event_date, 'data', r.data, 'at', r.sent_at) order by r.sent_at desc), '[]'::jsonb)
             from public.client_reviews r where r.sent_at is not null));
end $$;

create or replace function public.rv_msg(p_code text, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.cf_check(p_code);
  if length(coalesce(p_text, '')) not between 1 and 3000 then raise exception 'bad_data'; end if;
  insert into public.client_texts as t (id, body) values ('thanks', p_text) on conflict (id) do update set body = excluded.body;
end $$;

-- קישור ההמלצה של תיק אחד. השמות והתאריך נשמרים כאן, כדי שההמלצה תישאר גם אם התיק יימחק
create or replace function public.rv_open(p_code text, p_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  perform public.cf_check(p_code);
  insert into public.client_reviews as r (file_id, names, event_date)
  select f.id, coalesce(f.data ->> 'names', ''), coalesce(f.data ->> 'date', '') from public.client_files f where f.id = p_id
  on conflict (file_id) do update set names = excluded.names, event_date = excluded.event_date
  returning r.token into t;
  if t is null then raise exception 'no_file'; end if;
  return t;
end $$;

-- למשפחה: רק השמות, והאם כבר נשלחה המלצה
create or replace function public.rv_get(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('names', r.names, 'sent', r.sent_at is not null) from public.client_reviews r where r.token = p_token $$;

create or replace function public.rv_put(p_token text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare d jsonb;
begin
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 20000 then raise exception 'bad_data'; end if;
  d := jsonb_build_object(
    'stars', case when p_data ->> 'stars' in ('1', '2', '3', '4', '5') then (p_data ->> 'stars')::int else 0 end,
    'how', left(coalesce(p_data ->> 'how', ''), 3000), 'rec', left(coalesce(p_data ->> 'rec', ''), 3000),
    'by', left(coalesce(p_data ->> 'by', ''), 80), 'pub', coalesce(p_data ->> 'pub', '') = 'true');
  update public.client_reviews r set data = d, sent_at = now() where r.token = p_token and r.sent_at is null;
  if not found then
    if exists (select 1 from public.client_reviews r where r.token = p_token) then raise exception 'already_sent'; end if;
    raise exception 'bad_link';
  end if;
end $$;

revoke all on function public.rv_list(text), public.rv_msg(text, text), public.rv_open(text, text), public.rv_get(text), public.rv_put(text, jsonb) from public, anon, authenticated;
grant execute on function public.rv_list(text), public.rv_msg(text, text), public.rv_open(text, text), public.rv_get(text), public.rv_put(text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
