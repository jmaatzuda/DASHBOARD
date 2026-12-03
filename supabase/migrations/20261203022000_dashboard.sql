create schema commercial;
revoke all on schema commercial from public, anon, authenticated;

create table commercial.members (
  email text primary key check (email = lower(trim(email)) and length(email) <= 254),
  role text not null check (role in ('admin','editor','viewer')),
  active boolean not null default true
);
create table commercial.segments (name text primary key check (length(trim(name)) between 1 and 200));
create table commercial.customers (
  code text primary key check (length(trim(code)) between 1 and 200),
  segment text not null references commercial.segments
);
create table commercial.regions (name text primary key check (length(trim(name)) between 1 and 200));
create table commercial.locations (
  id bigint generated always as identity primary key,
  region text not null references commercial.regions,
  state text not null check (length(trim(state)) between 1 and 200),
  unique (region,state)
);
create table commercial.categories (name text primary key check (length(trim(name)) between 1 and 200));
create table commercial.subcategories (
  id bigint generated always as identity primary key,
  category text not null references commercial.categories,
  name text not null check (length(trim(name)) between 1 and 200),
  unique (category,name)
);
create table commercial.products (
  id bigint generated always as identity primary key,
  subcategory_id bigint not null references commercial.subcategories,
  name text not null check (length(trim(name)) between 1 and 500),
  unique (subcategory_id,name)
);
create table commercial.orders (
  code text primary key check (length(trim(code)) between 1 and 200),
  customer text not null references commercial.customers,
  location_id bigint not null references commercial.locations,
  order_year integer not null check (order_year between 1900 and 2200),
  order_date date check (extract(year from order_date) = order_year),
  archived boolean not null default false,
  version bigint not null default 1
);
create table commercial.lines (
  id bigint generated always as identity primary key,
  order_code text not null references commercial.orders,
  product_id bigint not null references commercial.products,
  sales numeric check (abs(sales) < 1e15),
  quantity integer check (quantity > 0),
  discount numeric check (discount between 0 and 1),
  profit numeric check (abs(profit) < 1e15),
  archived boolean not null default false,
  version bigint not null default 1
);
create index on commercial.lines(order_code);
create index on commercial.lines(product_id);
create index on commercial.orders(customer);
create index on commercial.orders(location_id);
create index on commercial.customers(segment);

create table commercial.imports (
  id uuid primary key,
  filename text not null check (length(filename) between 1 and 255),
  actor uuid,
  created_at timestamptz not null default now(),
  result jsonb not null default '{}'::jsonb
);
create table commercial.import_reviews (
  import_id uuid not null references commercial.imports,
  order_code text not null references commercial.orders,
  rows jsonb not null,
  status text not null default 'pending' check (status in ('pending','skipped','added')),
  primary key (import_id,order_code)
);
create table commercial.audit (
  id bigint generated always as identity primary key,
  event_at timestamptz not null default now(),
  actor uuid,
  actor_email text,
  entity text not null,
  operation text not null,
  before_value jsonb,
  after_value jsonb
);
create function commercial.record_change() returns trigger language plpgsql set search_path = '' as $$
begin
  insert into commercial.audit(actor,actor_email,entity,operation,before_value,after_value)
  values (auth.uid(),auth.jwt()->>'email',tg_table_name,tg_op,
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end $$;
do $$
declare t text;
begin
  foreach t in array array['members','segments','customers','regions','locations','categories','subcategories','products','orders','lines','imports','import_reviews'] loop
    execute format('create trigger audit_change after insert or update or delete on commercial.%I for each row execute function commercial.record_change()',t);
  end loop;
end $$;

create function commercial.role() returns text language sql stable set search_path = '' as $$
  select role from commercial.members
  where email = lower(auth.jwt()->>'email') and active and auth.uid() is not null
$$;
create function commercial.require_role(roles text[]) returns void language plpgsql stable set search_path = '' as $$
begin
  if not coalesce(commercial.role() = any(roles),false) then
    raise exception 'No tienes permiso para esta operación.' using errcode='42501';
  end if;
end $$;
create function public.dashboard_role() returns text language sql stable security definer set search_path = '' as $$
  select commercial.role()
$$;
create function public.dashboard_rows(after_id bigint default 0, show_archived boolean default false)
returns table(id bigint, data jsonb, order_date date, line_version bigint, order_version bigint, line_archived boolean, order_archived boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform commercial.require_role(array['admin','editor','viewer']);
  if show_archived then perform commercial.require_role(array['admin']); end if;
  return query
  select l.id,jsonb_build_array(o.order_year,o.code,c.code,c.segment,g.region,g.state,s.category,s.name,p.name,
    l.sales,l.quantity,l.discount,l.profit),o.order_date,l.version,o.version,l.archived,o.archived
  from commercial.lines l join commercial.orders o on o.code=l.order_code
  join commercial.customers c on c.code=o.customer join commercial.locations g on g.id=o.location_id
  join commercial.products p on p.id=l.product_id join commercial.subcategories s on s.id=p.subcategory_id
  where l.id > after_id and (show_archived or (not l.archived and not o.archived))
  order by l.id limit 500;
end $$;

create function commercial.dimensions(r jsonb) returns table(location_key bigint, product_key bigint)
language plpgsql set search_path = '' as $$
declare subkey bigint;
begin
  insert into commercial.segments values (r->>3) on conflict do nothing;
  insert into commercial.customers values (r->>2,r->>3) on conflict do nothing;
  if not exists(select 1 from commercial.customers where code=r->>2 and segment=r->>3) then
    raise exception 'El cliente % ya pertenece a otro segmento.',r->>2;
  end if;
  insert into commercial.regions values (r->>4) on conflict do nothing;
  insert into commercial.locations(region,state) values (r->>4,r->>5) on conflict do nothing;
  select id into location_key from commercial.locations where region=r->>4 and state=r->>5;
  insert into commercial.categories values (r->>6) on conflict do nothing;
  insert into commercial.subcategories(category,name) values (r->>6,r->>7) on conflict do nothing;
  select id into subkey from commercial.subcategories where category=r->>6 and name=r->>7;
  insert into commercial.products(subcategory_id,name) values (subkey,r->>8) on conflict do nothing;
  select id into product_key from commercial.products where subcategory_id=subkey and name=r->>8;
  return next;
end $$;

create function commercial.write_line(r jsonb, line_id bigint, expected_version bigint, historical boolean default false)
returns bigint language plpgsql set search_path = '' as $$
declare d record; o commercial.orders; result bigint; full_date date;
begin
  if jsonb_typeof(r) <> 'array' or jsonb_array_length(r) not in (13,14) then raise exception 'Formato de línea inválido.'; end if;
  if not historical and exists (select 1 from generate_series(9,12) i where jsonb_typeof(r->i) is distinct from 'number') then
    raise exception 'Ventas, cantidad, descuento y utilidad son obligatorios.';
  end if;
  full_date := (r->>13)::date;
  select * into d from commercial.dimensions(r);
  insert into commercial.orders(code,customer,location_id,order_year,order_date)
  values (r->>1,r->>2,d.location_key,(r->>0)::integer,full_date) on conflict do nothing;
  select * into o from commercial.orders where code=r->>1 for update;
  if o.archived or o.customer <> r->>2 or o.location_id <> d.location_key or o.order_year <> (r->>0)::integer
    or (full_date is not null and o.order_date is not null and o.order_date <> full_date) then
    raise exception 'Los datos generales no coinciden con el pedido % o el pedido está archivado.',r->>1;
  end if;
  if line_id is null then
    insert into commercial.lines(order_code,product_id,sales,quantity,discount,profit)
    values (o.code,d.product_key,(r->>9)::numeric,(r->>10)::integer,(r->>11)::numeric,(r->>12)::numeric)
    returning id into result;
  else
    update commercial.lines set product_id=d.product_key,sales=(r->>9)::numeric,quantity=(r->>10)::integer,
      discount=(r->>11)::numeric,profit=(r->>12)::numeric,version=version+1
    where id=line_id and order_code=o.code and version=expected_version and not archived returning id into result;
    if result is null then raise exception 'La línea cambió. Actualiza el dashboard e inténtalo nuevamente.'; end if;
  end if;
  return result;
end $$;

create function public.dashboard_save_line(row_data jsonb, line_id bigint default null, expected_version bigint default null)
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  perform commercial.require_role(array['admin','editor']);
  return commercial.write_line(row_data,line_id,expected_version);
end $$;

create function public.dashboard_edit_order(order_code text, expected_version bigint, row_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare d record;
begin
  perform commercial.require_role(array['admin','editor']);
  select * into d from commercial.dimensions(row_data);
  update commercial.orders set customer=row_data->>2,location_id=d.location_key,
    order_year=(row_data->>0)::integer,order_date=(row_data->>13)::date,version=version+1
  where code=order_code and version=expected_version and not archived;
  if not found then raise exception 'El pedido cambió. Actualiza el dashboard.'; end if;
end $$;

create function public.dashboard_archive(order_code text, line_id bigint, expected_version bigint, archive_value boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform commercial.require_role(array['admin']);
  if line_id is null then
    update commercial.orders set archived=archive_value,version=version+1 where code=order_code and version=expected_version;
  else
    update commercial.lines l set archived=archive_value,version=version+1 where id=line_id and l.order_code=dashboard_archive.order_code and version=expected_version;
  end if;
  if not found then raise exception 'El registro cambió. Actualiza el dashboard.'; end if;
end $$;

create function public.dashboard_existing(codes text[]) returns setof text
language plpgsql stable security definer set search_path = '' as $$
begin
  perform commercial.require_role(array['admin','editor']);
  return query select code from commercial.orders where code=any(codes);
end $$;

create function public.dashboard_import(batch_id uuid, filename text, row_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare grouped record; r jsonb; summary jsonb; inserted integer := 0; pending integer := 0;
begin
  perform commercial.require_role(array['admin','editor']);
  if jsonb_typeof(row_data) <> 'array' or jsonb_array_length(row_data) not between 1 and 15000 then
    raise exception 'La carga debe contener entre 1 y 15.000 líneas.';
  end if;
  insert into commercial.imports(id,filename,actor) values(batch_id,filename,auth.uid()) on conflict do nothing;
  if not found then
    select i.result into summary from commercial.imports i where i.id=batch_id and i.actor=auth.uid();
    if not found then raise exception 'Carga inválida.'; end if;
    return summary;
  end if;
  for grouped in select item->>1 as code,jsonb_agg(item order by ord) as items
    from jsonb_array_elements(row_data) with ordinality as lines(item,ord) group by item->>1 order by item->>1 loop
    perform pg_advisory_xact_lock(hashtextextended(grouped.code,83179));
    if not exists(select 1 from commercial.orders where code=grouped.code) then
      r := grouped.items->0;
      perform commercial.write_line(r,null,null);
      for r in select value from jsonb_array_elements(grouped.items) with ordinality as x(value,ord) where ord>1 order by ord loop
        perform commercial.write_line(r,null,null);
      end loop;
      inserted := inserted+jsonb_array_length(grouped.items);
    else
      insert into commercial.import_reviews values(batch_id,grouped.code,grouped.items,'pending');
      pending := pending+1;
    end if;
  end loop;
  summary := jsonb_build_object('lines',inserted,'pending',pending);
  update commercial.imports set result=summary where id=batch_id;
  return summary;
end $$;
create function public.dashboard_reviews() returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform commercial.require_role(array['admin','editor']);
  return query select jsonb_build_object('import_id',r.import_id,'order_code',r.order_code,'rows',r.rows,'filename',i.filename)
  from commercial.import_reviews r join commercial.imports i on i.id=r.import_id
  where r.status='pending' order by i.created_at desc,r.order_code limit 100;
end $$;
create function public.dashboard_review(batch_id uuid, code text, add_lines boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare review commercial.import_reviews; r jsonb;
begin
  perform commercial.require_role(array['admin','editor']);
  select * into review from commercial.import_reviews where import_id=batch_id and order_code=code and status='pending' for update;
  if not found then raise exception 'La revisión ya se resolvió.'; end if;
  if add_lines then
    for r in select value from jsonb_array_elements(review.rows) loop
      perform commercial.write_line(r,null,null);
    end loop;
  end if;
  update commercial.import_reviews set status=case when add_lines then 'added' else 'skipped' end
    where import_id=batch_id and order_code=code;
end $$;

create function public.dashboard_audit() returns setof commercial.audit
language plpgsql stable security definer set search_path = '' as $$
begin
  perform commercial.require_role(array['admin']);
  return query select * from commercial.audit order by id desc limit 100;
end $$;
create function public.dashboard_members() returns setof commercial.members
language plpgsql stable security definer set search_path = '' as $$
begin
  perform commercial.require_role(array['admin']);
  return query select * from commercial.members order by email;
end $$;
create function public.dashboard_member(email_value text, role_value text, active_value boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform commercial.require_role(array['admin']);
  perform pg_advisory_xact_lock(90674023);
  if lower(trim(email_value))=lower(auth.jwt()->>'email') and (not active_value or role_value<>'admin') then
    raise exception 'Otro administrador debe modificar tu acceso.';
  end if;
  if active_value and (select count(*) from commercial.members where active and email<>lower(trim(email_value)))>=10 then
    raise exception 'Se alcanzó el límite de 10 usuarios activos.';
  end if;
  insert into commercial.members values(lower(trim(email_value)),role_value,active_value)
  on conflict (email) do update set role=excluded.role,active=excluded.active;
end $$;
do $$
declare proc regprocedure;
begin
  for proc in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname like 'dashboard\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated',proc);
    execute format('grant execute on function %s to authenticated',proc);
  end loop;
end $$;
