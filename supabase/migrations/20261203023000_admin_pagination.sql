drop function public.dashboard_catalogs(text);
create function public.dashboard_catalogs(kind text, page_start integer default 0) returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform commercial.require_role(array['admin']);
  case kind
    when 'segments' then return query select to_jsonb(x) from commercial.segments x order by name limit 500 offset page_start;
    when 'customers' then return query select to_jsonb(x) from commercial.customers x order by code limit 500 offset page_start;
    when 'regions' then return query select to_jsonb(x) from commercial.regions x order by name limit 500 offset page_start;
    when 'locations' then return query select to_jsonb(x) from commercial.locations x order by region,state limit 500 offset page_start;
    when 'categories' then return query select to_jsonb(x) from commercial.categories x order by name limit 500 offset page_start;
    when 'subcategories' then return query select to_jsonb(x) from commercial.subcategories x order by category,name limit 500 offset page_start;
    when 'products' then return query select to_jsonb(x) from commercial.products x order by name,id limit 500 offset page_start;
    else raise exception 'Catálogo desconocido.';
  end case;
end $$;
revoke all on function public.dashboard_catalogs(text,integer) from public,anon,authenticated;
grant execute on function public.dashboard_catalogs(text,integer) to authenticated;

drop function public.dashboard_audit();
create function public.dashboard_audit(before_id bigint default null) returns setof commercial.audit
language plpgsql stable security definer set search_path = '' as $$
begin
  perform commercial.require_role(array['admin']);
  return query select * from commercial.audit
  where before_id is null or id < before_id order by id desc limit 100;
end $$;
revoke all on function public.dashboard_audit(bigint) from public,anon,authenticated;
grant execute on function public.dashboard_audit(bigint) to authenticated;
