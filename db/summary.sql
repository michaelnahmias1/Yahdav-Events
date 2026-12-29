-- סיכומי האירועים ביומן גם לעובדים, עם קוד הצוות.
-- מדביקים ומריצים פעם אחת. אין כאן מה לשנות, ושום נתון או קוד לא משתנה.
-- העובד מקבל רק את הסיכום: בלי טלפונים, בלי הקישור של הזוג ובלי הזמנת המטבח, ובלי אפשרות לשנות.
create or replace function public.cf_summary(p_code text) returns table (id text, data jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.app_open(p_code) then raise exception 'bad_code'; end if;
  return query select f.id, (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(f.data) e
    where e.key = any (public.cf_couple_keys() || array['names','date','place','guests'])) from public.client_files f;
end $$;
revoke all on function public.cf_summary(text) from public, anon, authenticated;
grant execute on function public.cf_summary(text) to anon, authenticated;
notify pgrst, 'reload schema';
