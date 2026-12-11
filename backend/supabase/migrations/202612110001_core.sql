create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  role text not null default 'citizen' check (role in ('citizen', 'admin')),
  created_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, role)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', ''), 'citizen');
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.create_profile_for_new_user();

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default ('CA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  citizen_id uuid not null references public.profiles(id) on delete restrict,
  citizen_name text not null default '',
  brigade_key text not null check (brigade_key in ('emergency', 'social-health', 'neighborhood-security')),
  brigade_name text not null,
  subtopic text not null,
  description text not null default '' check (char_length(description) <= 1200),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  reference text not null default '',
  status text not null default 'received' check (status in ('received', 'accepted', 'unavailable', 'scheduled', 'attended')),
  provider_name text,
  scheduled_for timestamptz,
  attention_place text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint scheduled_request_has_details check (
    status <> 'scheduled' or (provider_name is not null and scheduled_for is not null and attention_place is not null)
  )
);

create index requests_citizen_created_idx on public.requests (citizen_id, created_at desc);
create index requests_status_created_idx on public.requests (status, created_at desc);

create table public.request_events (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.requests(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  event_type text not null,
  old_status text,
  new_status text not null,
  message text not null default '',
  created_at timestamptz not null default now()
);

create index request_events_timeline_idx on public.request_events (request_id, created_at);

create or replace function public.append_request_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_type text;
  v_message text;
begin
  if tg_op = 'INSERT' then
    v_event_type := 'received';
    v_message := 'Solicitud registrada';
  elsif old.status is distinct from new.status then
    v_event_type := new.status;
    v_message := case new.status
      when 'accepted' then 'Solicitud aceptada por el equipo.'
      when 'unavailable' then 'El equipo reportó que no tiene disponibilidad.'
      when 'scheduled' then 'Se registró una atención con proveedor, fecha y lugar.'
      when 'attended' then 'La atención fue marcada como realizada.'
      else 'El estado de la solicitud fue actualizado.'
    end;
  else
    v_event_type := 'details_updated';
    v_message := 'Se actualizaron los detalles de coordinación.';
  end if;

  insert into public.request_events (request_id, actor_id, event_type, old_status, new_status, message)
  values (new.id, auth.uid(), v_event_type, case when tg_op = 'INSERT' then null else old.status end, new.status, v_message);

  return new;
end;
$$;

create or replace function public.touch_request_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger requests_touch_updated_at
before update on public.requests
for each row execute procedure public.touch_request_updated_at();

create trigger requests_append_event
after insert or update on public.requests
for each row execute procedure public.append_request_event();

alter table public.profiles enable row level security;
alter table public.requests enable row level security;
alter table public.request_events enable row level security;

create policy "profiles_read_self_or_admin" on public.profiles
for select to authenticated
using (id = auth.uid() or public.is_admin());

create policy "requests_read_owner_or_admin" on public.requests
for select to authenticated
using (citizen_id = auth.uid() or public.is_admin());

create policy "citizens_create_own_received_request" on public.requests
for insert to authenticated
with check (
  citizen_id = auth.uid()
  and status = 'received'
  and provider_name is null
  and scheduled_for is null
  and attention_place is null
);

create policy "admins_update_requests" on public.requests
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "request_events_read_owner_or_admin" on public.request_events
for select to authenticated
using (
  exists (
    select 1 from public.requests r
    where r.id = request_events.request_id
      and (r.citizen_id = auth.uid() or public.is_admin())
  )
);

grant select on public.profiles to authenticated;
grant select on public.requests to authenticated;
grant insert (citizen_id, citizen_name, brigade_key, brigade_name, subtopic, description, latitude, longitude, reference) on public.requests to authenticated;
grant update (status, provider_name, scheduled_for, attention_place) on public.requests to authenticated;
grant select on public.request_events to authenticated;
