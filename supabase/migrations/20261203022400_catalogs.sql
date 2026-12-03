alter table commercial.customers drop constraint customers_segment_fkey,
  add foreign key (segment) references commercial.segments on update cascade;
alter table commercial.orders drop constraint orders_customer_fkey,
  add foreign key (customer) references commercial.customers on update cascade;
alter table commercial.locations drop constraint locations_region_fkey,
  add foreign key (region) references commercial.regions on update cascade;
alter table commercial.subcategories drop constraint subcategories_category_fkey,
  add foreign key (category) references commercial.categories on update cascade;

create function public.dashboard_catalogs(kind text) returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform commercial.require_role(array['admin']);
  case kind
    when 'segments' then return query select to_jsonb(x) from commercial.segments x order by name;
    when 'customers' then return query select to_jsonb(x) from commercial.customers x order by code;
    when 'regions' then return query select to_jsonb(x) from commercial.regions x order by name;
    when 'locations' then return query select to_jsonb(x) from commercial.locations x order by region,state;
    when 'categories' then return query select to_jsonb(x) from commercial.categories x order by name;
    when 'subcategories' then return query select to_jsonb(x) from commercial.subcategories x order by category,name;
    when 'products' then return query select to_jsonb(x) from commercial.products x order by name;
    else raise exception 'Catálogo desconocido.';
  end case;
end $$;

create function public.dashboard_save_catalog(kind text, previous jsonb, entry jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform commercial.require_role(array['admin']);
  if previous is null then
    case kind
      when 'segments' then insert into commercial.segments values (entry->>'name');
      when 'customers' then insert into commercial.customers values (entry->>'code',entry->>'segment');
      when 'regions' then insert into commercial.regions values (entry->>'name');
      when 'locations' then insert into commercial.locations(region,state) values (entry->>'region',entry->>'state');
      when 'categories' then insert into commercial.categories values (entry->>'name');
      when 'subcategories' then insert into commercial.subcategories(category,name) values (entry->>'category',entry->>'name');
      when 'products' then insert into commercial.products(subcategory_id,name) values ((entry->>'subcategory_id')::bigint,entry->>'name');
      else raise exception 'Catálogo desconocido.';
    end case;
    return;
  end if;
  case kind
    when 'segments' then update commercial.segments x set name=entry->>'name' where to_jsonb(x)=previous;
    when 'customers' then update commercial.customers x set code=entry->>'code',segment=entry->>'segment' where to_jsonb(x)=previous;
    when 'regions' then update commercial.regions x set name=entry->>'name' where to_jsonb(x)=previous;
    when 'locations' then update commercial.locations x set region=entry->>'region',state=entry->>'state' where to_jsonb(x)=previous;
    when 'categories' then update commercial.categories x set name=entry->>'name' where to_jsonb(x)=previous;
    when 'subcategories' then update commercial.subcategories x set category=entry->>'category',name=entry->>'name' where to_jsonb(x)=previous;
    when 'products' then update commercial.products x set subcategory_id=(entry->>'subcategory_id')::bigint,name=entry->>'name' where to_jsonb(x)=previous;
    else raise exception 'Catálogo desconocido.';
  end case;
  if not found then raise exception 'El catálogo cambió. Vuelve a abrirlo.'; end if;
end $$;
revoke all on function public.dashboard_catalogs(text), public.dashboard_save_catalog(text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.dashboard_catalogs(text), public.dashboard_save_catalog(text,jsonb,jsonb) to authenticated;

create or replace function public.dashboard_save_line(row_data jsonb, line_id bigint default null, expected_version bigint default null)
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  perform commercial.require_role(array['admin','editor']);
  perform pg_advisory_xact_lock(hashtextextended(row_data->>1,83179));
  return commercial.write_line(row_data,line_id,expected_version);
end $$;

create table commercial.initial_invitation (
  id boolean primary key default true check (id),
  token_hash text not null,
  email text not null references commercial.members
);
create function public.dashboard_consume_invitation(token_value text) returns text
language sql security definer set search_path = '' as $$
  delete from commercial.initial_invitation
  where token_hash=encode(sha256(convert_to(token_value,'UTF8')),'hex')
  returning email
$$;
revoke all on function public.dashboard_consume_invitation(text) from public,anon,authenticated;
grant execute on function public.dashboard_consume_invitation(text) to service_role;
