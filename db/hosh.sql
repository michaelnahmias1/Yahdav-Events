-- סידורי הושבה: רשימת המוזמנים, המשפחה והדיילת.
-- גרסה 2: אישורי הגעה, מנות מיוחדות, קבוצות וכלים לדיילת.
-- מדביקים ומריצים פעם אחת, גם מי שכבר הפעיל את הגרסה הקודמת. אין כאן מה לשנות, ושום נתון או קוד קיים לא משתנה. אפשר להריץ שוב.
--   קוד אישי      פותח את כל הרובריקה. נקבע פעם אחת מתוך האפליקציה, עם קוד המנהלים.
--   קישור משפחה   פותח אירוע אחד: רשימת מוזמנים, הושבה ושליחת הזמנות.
--   קישור דיילת   פותח אירוע אחד: שמות ושולחנות בלבד, בלי טלפונים. סימון מי הגיע, העברת שולחן והוספת אורח.
--   קישור אישי    פותח למוזמן אחד רק את אישור ההגעה שלו.
-- הסקיצות נקראות מהאפליקציה ומתיקי הלקוחות, ולעולם לא נכתבות מכאן.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.gs_owner (id int primary key default 1 check (id = 1), code_hash text not null);
create table if not exists public.gs_events (
  id text primary key,
  fam text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  host text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  src text not null check (src in ('app', 'tik')),
  src_id text not null,
  plan jsonb,
  data jsonb not null default '{}'::jsonb,
  locked boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.gs_guests (
  ev text not null references public.gs_events (id) on delete cascade,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  arr int,
  arr_at timestamptz,
  primary key (ev, id)
);
alter table public.gs_guests add column if not exists tok text unique default encode(extensions.gen_random_bytes(10), 'hex');
alter table public.gs_guests add column if not exists rs jsonb;
alter table public.gs_owner enable row level security;
alter table public.gs_events enable row level security;
alter table public.gs_guests enable row level security;
revoke all on public.gs_owner, public.gs_events, public.gs_guests from public, anon, authenticated;

create or replace function public.gs_own(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.gs_owner o where o.code_hash = extensions.crypt(coalesce(p_code, ''), o.code_hash)) $$;

create or replace function public.gs_check(p_code text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin if not public.gs_own(p_code) then raise exception 'bad_code'; end if; end $$;

-- האם כבר נקבע קוד אישי, והאם הקוד שבמכשיר הזה הוא קוד מנהלים
create or replace function public.gs_state(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('v', 2, 'set', exists (select 1 from public.gs_owner),
    'mgr', exists (select 1 from public.app_codes a where a.role = 'manager' and a.code_hash = extensions.crypt(coalesce(p_code, ''), a.code_hash))) $$;

-- קביעת הקוד האישי. אפשרית רק כל עוד לא נקבע קוד
create or replace function public.gs_claim(p_manager text, p_code text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.cf_check(p_manager);
  if length(coalesce(p_code, '')) < 8 then raise exception 'short_code'; end if;
  if public.app_open(p_code) then raise exception 'same_code'; end if;
  insert into public.gs_owner (id, code_hash) values (1, extensions.crypt(p_code, extensions.gen_salt('bf', 8))) on conflict (id) do nothing;
  if not found then raise exception 'taken'; end if;
end $$;

create or replace function public.gs_int(p jsonb, p_max int) returns int
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) = 'number' then least(greatest(p::numeric, 0), p_max)::int else 0 end $$;

-- מנות מיוחדות: צמחוני, טבעוני, ללא גלוטן, ומלל חופשי
create or replace function public.gs_meals(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('v', public.gs_int(p -> 'v', 60), 'g', public.gs_int(p -> 'g', 60), 'f', public.gs_int(p -> 'f', 60), 'x', left(coalesce(p ->> 'x', ''), 200)) $$;

-- הסקיצה כמו שהיא עכשיו במקור שלה
create or replace function public.gs_live(p_src text, p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p_src = 'app'
    then (select d.data from public.docs d where d.col = 'plans' and d.id = p_id and d.data is not null and coalesce(d.data ->> '_deleted', '') <> 'true')
    else (select f.data -> 'plan' from public.client_files f where f.id = p_id and jsonb_typeof(f.data -> 'plan') = 'object') end $$;

create or replace function public.gs_list(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.gs_check(p_code);
  return jsonb_build_object('v', 2,
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'fam', e.fam, 'host', e.host, 'src', e.src, 'src_id', e.src_id, 'data', e.data, 'locked', e.locked,
        'n', coalesce(g.n, 0), 'arr', coalesce(g.a, 0))), '[]'::jsonb)
      from public.gs_events e left join (select x.ev, sum(case when x.data ->> 'c' ~ '^\d{1,4}$' then (x.data ->> 'c')::int else 0 end
        + case when x.data ->> 'w' ~ '^\d{1,4}$' then (x.data ->> 'w')::int else 0 end) n, sum(x.arr) a from public.gs_guests x where x.arr is not null or coalesce(x.rs ->> 's', '') <> 'no' group by x.ev) g on g.ev = e.id),
    'plans', (select coalesce(jsonb_agg(s.j), '[]'::jsonb) from (
      select jsonb_build_object('src', 'app', 'id', d.id, 'name', d.data ->> 'name', 'date', d.data ->> 'date', 'place', d.data ->> 'venue', 'plan', d.data) j
        from public.docs d where d.col = 'plans' and d.data is not null and coalesce(d.data ->> '_deleted', '') <> 'true'
      union all
      select jsonb_build_object('src', 'tik', 'id', f.id, 'name', f.data ->> 'names', 'date', f.data ->> 'date', 'place', f.data ->> 'place', 'plan', f.data -> 'plan')
        from public.client_files f where f.id not like 'rv-%' and jsonb_typeof(f.data -> 'plan') = 'object') s));
end $$;

create or replace function public.gs_event(p_code text, p_id text, p_src text, p_src_id text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.gs_events;
begin
  perform public.gs_check(p_code);
  if length(coalesce(p_id, '')) not between 8 and 80 or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 20000
    or public.gs_live(p_src, p_src_id) is null then raise exception 'bad_data'; end if;
  insert into public.gs_events (id, src, src_id, plan, data) values (p_id, p_src, p_src_id, public.gs_live(p_src, p_src_id), p_data)
  on conflict (id) do nothing;
  select * into e from public.gs_events x where x.id = p_id;
  return jsonb_build_object('id', e.id, 'fam', e.fam, 'host', e.host);
end $$;

-- op: lock / unlock / delete / links (קישורים חדשים, הישנים מפסיקים לעבוד)
create or replace function public.gs_admin(p_code text, p_id text, p_op text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.gs_check(p_code);
  if p_op = 'delete' then delete from public.gs_events e where e.id = p_id;
  elsif p_op in ('lock', 'unlock') then update public.gs_events e set locked = (p_op = 'lock') where e.id = p_id;
  elsif p_op = 'links' then update public.gs_events e set fam = encode(extensions.gen_random_bytes(16), 'hex'), host = encode(extensions.gen_random_bytes(16), 'hex') where e.id = p_id;
  else raise exception 'bad_data'; end if;
end $$;

create or replace function public.gs_open(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.gs_events; p jsonb; h boolean;
begin
  select * into e from public.gs_events x where x.fam = p_token or x.host = p_token;
  if not found then return null; end if;
  h := e.host = p_token;
  p := public.gs_live(e.src, e.src_id);
  if p is null then p := e.plan;
  elsif p is distinct from e.plan then update public.gs_events x set plan = p where x.id = e.id; end if;
  return jsonb_build_object('v', 2, 'id', e.id, 'role', case when h then 'host' else 'fam' end, 'locked', e.locked, 'plan', p,
    'data', case when h then (select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb) from jsonb_each(e.data) k where k.key in ('names', 'date', 'time', 'place')) else e.data end,
    'guests', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'arr', g.arr, 'at', g.arr_at, 'rs', g.rs, 'tok', case when not h then g.tok end,
        'd', case when h then (select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb) from jsonb_each(g.data) k where k.key in ('n', 'c', 'w', 't', 'u', 'm', 'gr', 'aw', 'x')) else g.data end)), '[]'::jsonb)
      from public.gs_guests g where g.ev = e.id));
end $$;

-- שינויים במוזמנים. המשפחה: הכול, כל עוד לא ננעל. הדיילת: מי הגיע, מעבר שולחן ואורח חדש.
-- כל שורה: {id, p: {שדות ששונו}, rs: תשובה שהמשפחה סימנה או null, del: true, arr: מספר או null}
create or replace function public.gs_put(p_token text, p_code text, p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.gs_events; r jsonb; c jsonb; h boolean; can boolean; a int; ks text[];
begin
  select * into e from public.gs_events x where x.fam = p_token or x.host = p_token;
  if not found then raise exception 'bad_link'; end if;
  h := e.host = p_token;
  can := not h and (not e.locked or public.gs_own(p_code));
  if jsonb_typeof(p_rows) is distinct from 'array' or length(p_rows::text) > 1000000 then raise exception 'bad_data'; end if;
  for r in select x.value from jsonb_array_elements(p_rows) x loop
    if length(coalesce(r ->> 'id', '')) not between 1 and 40 then raise exception 'bad_data'; end if;
    if h and (r ? 'del' or r ? 'rs') then raise exception 'bad_data'; end if;
    if not h and not can and (r ? 'del' or r ? 'p' or r ? 'rs') then raise exception 'locked'; end if;
    if r ? 'del' then delete from public.gs_guests g where g.ev = e.id and g.id = r ->> 'id'; continue; end if;
    if r ? 'p' then
      ks := case when not h then array['n', 'f', 'c', 'w', 't', 'u', 'm', 'gr', 'aw', 'x', 'sa', 'sr', 'sy', 'st']
        when exists (select 1 from public.gs_guests g where g.ev = e.id and g.id = r ->> 'id') then array['t', 'u', 'aw']
        else array['n', 'c', 'w', 't', 'u', 'aw', 'x'] end;
      select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb) into c from jsonb_each(r -> 'p') k
        where k.key = any (ks) and jsonb_typeof(k.value) in ('string', 'number', 'null') and length(k.value::text) <= 400;
      -- שורה חדשה נוצרת רק עם שם, כדי שעריכה מאוחרת לא תחזיר מוזמן שנמחק
      if c ? 'n' then
        insert into public.gs_guests as g (ev, id, data) values (e.id, r ->> 'id', c) on conflict (ev, id) do update set data = g.data || excluded.data;
      else update public.gs_guests g set data = g.data || c where g.ev = e.id and g.id = r ->> 'id'; end if;
    end if;
    if r ? 'rs' then
      update public.gs_guests g set rs = case when r -> 'rs' ->> 's' in ('yes', 'no', 'maybe')
        then coalesce(g.rs, '{}'::jsonb) || public.gs_meals(r -> 'rs') || jsonb_build_object('s', r -> 'rs' ->> 's', 'at', now()) end where g.ev = e.id and g.id = r ->> 'id';
    end if;
    if r ? 'arr' then
      a := case when jsonb_typeof(r -> 'arr') = 'number' then least(greatest((r ->> 'arr')::numeric, 0), 500)::int end;
      update public.gs_guests g set arr = a, arr_at = case when a is null then null else now() end where g.ev = e.id and g.id = r ->> 'id';
    end if;
  end loop;
  if (select count(*) from public.gs_guests g where g.ev = e.id) > 3000 then raise exception 'too_many'; end if;
end $$;

-- המוזמן עצמו: רואה את פרטי האירוע ואת התשובה שלו. השולחן מוצג רק מיומיים לפני האירוע
create or replace function public.gs_rsvp(p_tok text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('n', g.data ->> 'n', 'c', g.data -> 'c', 'w', g.data -> 'w', 'rs', g.rs,
    'sep', coalesce(public.gs_live(e.src, e.src_id), e.plan) ->> 'mode' = 'sep', 'past', d.d < d.t,
    't', case when d.d - d.t <= 2 then g.data -> 't' end, 'u', case when d.d - d.t <= 2 then g.data -> 'u' end,
    'e', (select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb) from jsonb_each(e.data) k where k.key in ('names', 'date', 'time', 'place', 'waze')))
  from public.gs_guests g join public.gs_events e on e.id = g.ev
    cross join lateral (select (now() at time zone 'Asia/Jerusalem')::date t, case when e.data ->> 'date' ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d)$|^\d{4}-(0[13-9]|1[0-2])-30$|^\d{4}-(0[13578]|1[02])-31$'
      and e.data ->> 'date' !~ '-02-29$' then (e.data ->> 'date')::date end d) d
  where g.tok = p_tok $$;

create or replace function public.gs_answer(p_tok text, p_a jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare i jsonb; s text := p_a ->> 's'; c int; w int;
begin
  i := public.gs_rsvp(p_tok);
  if i is null then raise exception 'bad_link'; end if;
  if (i ->> 'past')::boolean then raise exception 'past'; end if;
  if s is null or s not in ('yes', 'no', 'maybe') or length(p_a::text) > 2000 then raise exception 'bad_data'; end if;
  c := public.gs_int(p_a -> 'c', 60); w := public.gs_int(p_a -> 'w', 60);
  if s <> 'no' and c + w < 1 then raise exception 'bad_data'; end if;
  update public.gs_guests g set
    data = case when s = 'no' then g.data else g.data || jsonb_build_object('c', c, 'w', w) end,
    rs = jsonb_build_object('s', s, 'at', now(), 'self', true, 'i', coalesce(g.rs -> 'i', to_jsonb(public.gs_int(g.data -> 'c', 500) + public.gs_int(g.data -> 'w', 500)))) || public.gs_meals(p_a)
  where g.tok = p_tok;
end $$;

-- פרטי האירוע ונוסח ההזמנה
create or replace function public.gs_info(p_token text, p_code text, p_patch jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.gs_events; c jsonb;
begin
  select * into e from public.gs_events x where x.fam = p_token;
  if not found then raise exception 'bad_link'; end if;
  if e.locked and not public.gs_own(p_code) then raise exception 'locked'; end if;
  if jsonb_typeof(p_patch) is distinct from 'object' or length(p_patch::text) > 20000 then raise exception 'bad_data'; end if;
  select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb) into c from jsonb_each(p_patch) k
    where k.key in ('names', 'date', 'time', 'place', 'waze', 'msg', 'rem', 'thx') and jsonb_typeof(k.value) = 'string';
  update public.gs_events x set data = x.data || c where x.id = e.id;
end $$;

revoke all on function public.gs_own(text), public.gs_check(text), public.gs_state(text), public.gs_claim(text, text), public.gs_live(text, text), public.gs_list(text),
  public.gs_event(text, text, text, text, jsonb), public.gs_admin(text, text, text), public.gs_open(text), public.gs_put(text, text, jsonb), public.gs_info(text, text, jsonb), public.gs_int(jsonb, int), public.gs_meals(jsonb), public.gs_rsvp(text), public.gs_answer(text, jsonb) from public, anon, authenticated;
grant execute on function public.gs_state(text), public.gs_claim(text, text), public.gs_list(text), public.gs_event(text, text, text, text, jsonb),
  public.gs_admin(text, text, text), public.gs_open(text), public.gs_put(text, text, jsonb), public.gs_info(text, text, jsonb), public.gs_rsvp(text), public.gs_answer(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
select 'הכול מוכן. חוזרים לאפליקציה ולוחצים על הרובריקה סידורי הושבה.' as "סיום";
