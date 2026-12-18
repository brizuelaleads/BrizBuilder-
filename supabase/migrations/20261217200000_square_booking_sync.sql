-- An opt-in, read-only projection. Imported appointments never enter invoice,
-- outbound calendar, lead nurture or advertising workflows.
alter table public.square_authorization_states
  add column requested_scopes text[];
alter table public.square_connections
  add column booking_location_id text,
  add column booking_location_name text,
  add column booking_since timestamptz,
  add column booking_paused boolean not null default true,
  add column booking_checked_at timestamptz,
  add column booking_next_scan timestamptz,
  add column booking_anchor timestamptz,
  add column booking_window integer not null default 0,
  add column booking_cursor text,
  add column booking_issue text,
  add constraint booking_activation_check check (booking_paused or
    (client_id is not null and booking_location_id is not null and booking_since is not null
      and scopes @> array['APPOINTMENTS_READ','APPOINTMENTS_ALL_READ','CUSTOMERS_READ','MERCHANT_PROFILE_READ'])),
  add constraint booking_connection_scope unique(id,organization_id,client_id);

create table public.square_booking_records (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null,
  organization_id uuid not null,
  client_id uuid not null,
  booking_id text not null,
  version bigint not null check (version >= 0),
  customer_id text,
  contact_id uuid references public.contacts(id) on delete set null,
  customer_name text,
  status text not null check (status in ('CONFIRMED','CANCELED','NO_SHOW')),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  booked_at timestamptz not null,
  -- A terminal version seen before confirmation is only a tombstone.
  first_confirmed_at timestamptz,
  provider_updated_at timestamptz not null,
  unique(connection_id, booking_id),
  foreign key(connection_id,organization_id,client_id)
    references public.square_connections(id,organization_id,client_id) on delete cascade
);
create index square_booking_calendar_idx on public.square_booking_records(organization_id,client_id,starts_at);
alter table public.square_booking_records enable row level security;
revoke all on public.square_booking_records from public, anon, authenticated;
grant select,insert,update,delete on public.square_booking_records to service_role;

-- The receipt is also the durable queue. Never persist customer notes, raw
-- webhook JSON, credentials or contact details in this table.
create table public.square_booking_jobs (
  connection_id uuid not null references public.square_connections(id) on delete cascade,
  event_id text not null,
  booking_id text not null,
  due_at timestamptz not null default now(),
  attempts integer not null default 0,
  lease uuid,
  finished_at timestamptz,
  primary key(connection_id,event_id)
);
create index square_booking_due_idx on public.square_booking_jobs(due_at) where finished_at is null;
alter table public.square_booking_jobs enable row level security;
revoke all on public.square_booking_jobs from public, anon, authenticated;
grant select,insert,update,delete on public.square_booking_jobs to service_role;

-- Clear only the disposable Square projection, never local contacts or billing
-- data. No access can survive revocation, account replacement or lost scopes.
create function public.reset_square_booking_access() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if new.disconnected_at is not null or new.status in ('disconnected','revoked')
    or (new.environment,new.merchant_id,new.organization_id,new.client_id) is distinct from
       (old.environment,old.merchant_id,old.organization_id,old.client_id)
    or not (new.scopes @> array['APPOINTMENTS_READ','APPOINTMENTS_ALL_READ','CUSTOMERS_READ','MERCHANT_PROFILE_READ']) then
    delete from public.square_booking_jobs where connection_id=old.id;
    delete from public.square_booking_records where connection_id=old.id;
    new.booking_paused := true;
    new.booking_since := null;
    new.booking_location_id := null;
    new.booking_location_name := null;
    new.booking_checked_at := null;
    new.booking_next_scan := null;
    new.booking_anchor := null;
    new.booking_window := 0;
    new.booking_cursor := null;
    new.booking_issue := null;
  end if;
  return new;
end $$;
create trigger reset_square_booking_access before update of status,disconnected_at,scopes,environment,merchant_id,organization_id,client_id
  on public.square_connections for each row execute function public.reset_square_booking_access();

create function public.enqueue_square_booking(p_environment text,p_merchant text,p_event text,p_booking text)
returns boolean language plpgsql security invoker set search_path = public, pg_temp as $$
declare target uuid;
begin
  select id into target from public.square_connections
   where merchant_id=p_merchant and environment=p_environment and disconnected_at is null
     and status in ('connected','attention') and not booking_paused and client_id is not null for share;
  if target is null then return false; end if;
  insert into public.square_booking_jobs(connection_id,event_id,booking_id)
    values(target,p_event,p_booking) on conflict do nothing;
  return found;
end $$;

-- Scan one page at a time. Do not regenerate work for a known version.
create function public.queue_square_booking_page(p_connection uuid,p_since timestamptz,p_page jsonb)
returns void language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  perform 1 from public.square_connections where id=p_connection and booking_since=p_since
    and not booking_paused and disconnected_at is null and status in ('connected','attention') for share;
  if not found then return; end if;
  insert into public.square_booking_jobs(connection_id,event_id,booking_id)
    select p_connection,'scan:'||b.id||':'||b.version,b.id
    from jsonb_to_recordset(p_page) as b(id text,version bigint)
    where not exists (select 1 from public.square_booking_records r
      where r.connection_id=p_connection and r.booking_id=b.id and r.version>=b.version)
    -- A previous read may have raced a pause. Recover only missing versions,
    -- leaving failed, leased and pending jobs on their own retry schedules.
    on conflict(connection_id,event_id) do update set finished_at=null, attempts=0, lease=null, due_at=now()
     where square_booking_jobs.finished_at is not null;
end $$;

-- Lease expiry recovers work even if the worker stops between fetch and save.
create function public.claim_square_bookings(p_environment text,p_limit int)
returns table(connection_id uuid,event_id text,booking_id text,lease uuid,attempts int)
language sql security invoker set search_path = public, pg_temp as $$
  with due as (
    select j.connection_id,j.event_id from public.square_booking_jobs j
    join public.square_connections c on c.id=j.connection_id
    where j.finished_at is null and j.due_at <= now() and j.attempts < 8
      and c.environment=p_environment and c.disconnected_at is null and not c.booking_paused
      and c.status in ('connected','attention')
    order by j.due_at limit least(20,greatest(1,p_limit))
    for update of j skip locked
  )
  update public.square_booking_jobs j
    set due_at=now()+interval '5 minutes',lease=gen_random_uuid(),attempts=j.attempts+1
    from due where j.connection_id=due.connection_id and j.event_id=due.event_id
    returning j.connection_id,j.event_id,j.booking_id,j.lease,j.attempts
$$;

-- The connection is locked and rechecked after the remote read. A late worker
-- cannot recreate records after a disconnect or roll back a newer version.
create function public.save_square_booking(
  p_connection uuid,p_environment text,p_merchant text,p_location text,p_since timestamptz,
  p_booking jsonb,p_customer jsonb
) returns boolean language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  c public.square_connections%rowtype;
  matched uuid;
  v_status text := p_booking->>'status';
  v_email text := lower(nullif(trim(p_customer->>'email'),''));
  v_phone text := nullif(regexp_replace(p_customer->>'phone','[^0-9]','','g'),'');
begin
  select * into c from public.square_connections where id=p_connection
   and environment=p_environment and merchant_id=p_merchant and booking_location_id=p_location
   and booking_since=p_since and not booking_paused and disconnected_at is null
   and client_id is not null and status in ('connected','attention') for update;
  if not found or (p_booking->>'createdAt')::timestamptz < c.booking_since then return false; end if;

  -- Keep only the version and times for an unseen terminal state. This blocks
  -- a slower worker from creating a stale confirmation after cancellation.
  if v_status <> 'CONFIRMED' then
    insert into public.square_booking_records as r
      (connection_id,organization_id,client_id,booking_id,version,status,starts_at,ends_at,booked_at,provider_updated_at)
    values(c.id,c.organization_id,c.client_id,p_booking->>'bookingId',(p_booking->>'version')::bigint,
      v_status,(p_booking->>'startsAt')::timestamptz,(p_booking->>'endsAt')::timestamptz,
      (p_booking->>'createdAt')::timestamptz,(p_booking->>'updatedAt')::timestamptz)
    on conflict(connection_id,booking_id) do update set status=excluded.status,version=excluded.version,
      provider_updated_at=excluded.provider_updated_at,starts_at=excluded.starts_at,ends_at=excluded.ends_at
      where r.version < excluded.version;
    return found;
  end if;
  -- Match only unambiguous, non-conflicting contact details. Preserve all
  -- existing lead sources, marketing permissions and customer edits.
  if v_email is not null or length(v_phone) >= 10 then
    select (array_agg(id))[1] into matched from public.contacts
     where organization_id=c.organization_id and client_id=c.client_id and archived_at is null
       and ((v_email is not null and lower(trim(email))=v_email)
         or (length(v_phone)>=10 and regexp_replace(phone,'[^0-9]','','g')=v_phone))
     having count(*)=1 and bool_and(
       (v_email is null or nullif(trim(email),'') is null or lower(trim(email))=v_email)
       and (v_phone is null or nullif(trim(phone),'') is null or regexp_replace(phone,'[^0-9]','','g')=v_phone));
  end if;

  insert into public.square_booking_records as r
    (connection_id,organization_id,client_id,booking_id,version,customer_id,contact_id,customer_name,
     status,starts_at,ends_at,booked_at,first_confirmed_at,provider_updated_at)
  values(c.id,c.organization_id,c.client_id,p_booking->>'bookingId',(p_booking->>'version')::bigint,
    p_booking->>'customerId',matched,left(p_customer->>'name',162),v_status,
    (p_booking->>'startsAt')::timestamptz,(p_booking->>'endsAt')::timestamptz,
    (p_booking->>'createdAt')::timestamptz,(p_booking->>'updatedAt')::timestamptz,
    (p_booking->>'updatedAt')::timestamptz)
  on conflict(connection_id,booking_id) do update set
    version=excluded.version,status=excluded.status,starts_at=excluded.starts_at,ends_at=excluded.ends_at,
    first_confirmed_at=coalesce(r.first_confirmed_at,excluded.first_confirmed_at),
    customer_id=excluded.customer_id,
    contact_id=case when p_customer is null and r.customer_id=excluded.customer_id then r.contact_id else excluded.contact_id end,
    customer_name=case when p_customer is null and r.customer_id=excluded.customer_id then r.customer_name else excluded.customer_name end,
    provider_updated_at=excluded.provider_updated_at
    where r.version < excluded.version or
      (r.version=excluded.version and r.status='CONFIRMED' and r.customer_id=excluded.customer_id
       and r.customer_name is null and r.contact_id is null
       and (excluded.customer_name is not null or excluded.contact_id is not null));
  return found;
end $$;

revoke execute on function public.reset_square_booking_access() from public, anon, authenticated;
revoke execute on function public.enqueue_square_booking(text,text,text,text) from public, anon, authenticated;
revoke execute on function public.queue_square_booking_page(uuid,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.queue_square_booking_page(uuid,timestamptz,jsonb) to service_role;
revoke execute on function public.claim_square_bookings(text,int) from public, anon, authenticated;
revoke execute on function public.save_square_booking(uuid,text,text,text,timestamptz,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.enqueue_square_booking(text,text,text,text) to service_role;
grant execute on function public.claim_square_bookings(text,int) to service_role;
grant execute on function public.save_square_booking(uuid,text,text,text,timestamptz,jsonb,jsonb) to service_role;
