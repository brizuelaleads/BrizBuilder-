-- A booking stays in Square. Link it to one ordinary CRM lead without
-- copying phone/email, running lead capture automations or claiming ad credit.
alter table public.square_booking_records
  add column lead_id uuid references public.leads(id) on delete set null,
  add column lead_linked_at timestamptz;

create index square_booking_customer_idx
  on public.square_booking_records(connection_id, customer_id, booked_at desc)
  where lead_id is not null;
create index square_booking_lead_idx on public.square_booking_records(lead_id)
  where lead_id is not null;

-- save_square_booking already locks the connection and rejects stale versions
-- before this AFTER trigger runs. Never create leads from a rejected upsert.
create function public.link_square_booking_lead() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  target_contact uuid;
  target_lead uuid;
  target_pipeline uuid;
  target_stage uuid;
  full_name text := coalesce(nullif(trim(new.customer_name), ''), 'Square customer');
begin
  if tg_op = 'UPDATE' and old.lead_linked_at is not null then
    -- Keep the original association across reschedules and cancellations.
    -- A deleted lead stays deleted. Don't expose a replacement buyer's details
    -- on the original lead if the provider reassigns the booking.
    if old.customer_id is not distinct from new.customer_id then return null; end if;
    update public.square_booking_records set lead_id=null, lead_linked_at=null where id=new.id;
  end if;
  if new.status <> 'CONFIRMED' or new.first_confirmed_at is null then return null; end if;
  if not exists (
    select 1 from public.square_connections c
    where c.id=new.connection_id and c.organization_id=new.organization_id and c.client_id=new.client_id
      and c.environment='production' and c.status in ('connected','attention')
      and c.disconnected_at is null and not c.booking_paused and new.booked_at >= c.booking_since
  ) then return null; end if;

  -- Match within this business only. Never merge people just by display name.
  target_contact := new.contact_id;
  if new.customer_id is not null then
    select l.id,l.contact_id into target_lead,target_contact
      from public.square_booking_records r
      join public.leads l on l.id=r.lead_id and l.organization_id=r.organization_id and l.client_id=r.client_id
      join public.contacts p on p.id=l.contact_id and p.organization_id=r.organization_id and p.client_id=r.client_id
      where r.connection_id=new.connection_id and r.customer_id=new.customer_id and r.id<>new.id
        and r.organization_id=new.organization_id and r.client_id=new.client_id
        and (target_contact is null or l.contact_id=target_contact)
        and l.archived_at is null and p.archived_at is null
      order by r.booked_at desc,r.id limit 1;
    if not found then target_contact := new.contact_id; end if;
  end if;
  if target_contact is not null then
    if not exists (select 1 from public.contacts where id=target_contact
      and organization_id=new.organization_id and client_id=new.client_id and archived_at is null)
    then return null; end if;
    if target_lead is null then
      select (array_agg(id))[1] into target_lead from public.leads
        where organization_id=new.organization_id and client_id=new.client_id
          and contact_id=target_contact and archived_at is null and status not in ('WON','LOST','SPAM')
        having count(*)=1;
    end if;
  else
    -- A transient customer lookup failure is retried with the same version.
    -- Leave the projection unlinked until the buyer can be identified.
    if new.customer_id is not null and new.customer_name is null then return null; end if;
    insert into public.contacts(organization_id,client_id,first_name,last_name,created_at)
      values(new.organization_id,new.client_id,split_part(full_name,' ',1),
        ltrim(substr(full_name,length(split_part(full_name,' ',1))+1)),new.booked_at)
      returning id into target_contact;
  end if;
  if target_lead is null then
    select p.id,s.id into target_pipeline,target_stage
      from public.pipelines p join public.pipeline_stages s on s.pipeline_id=p.id
      where p.organization_id=new.organization_id and s.organization_id=new.organization_id
        and (p.client_id=new.client_id or p.client_id is null) and p.is_default and s.slug='appointment-booked'
      order by p.client_id nulls last,p.id limit 1;
    insert into public.leads(organization_id,client_id,contact_id,pipeline_id,stage_id,
      service_requested,source,status,created_at,consent_status,meta_eligible,meta_eligibility_reason)
    values(new.organization_id,new.client_id,target_contact,target_pipeline,target_stage,
      'Online booking','Square','APPOINTMENT_BOOKED',new.booked_at,'unknown',false,'no_meta_attribution')
    returning id into target_lead;
  end if;
  update public.square_booking_records set lead_id=target_lead,lead_linked_at=now() where id=new.id;
  return null;
end $$;

revoke execute on function public.link_square_booking_lead() from public,anon,authenticated;
create trigger link_square_booking_lead after insert or update of version
  on public.square_booking_records for each row execute function public.link_square_booking_lead();

-- Replay only accepted, already imported bookings in active live workspaces.
-- Process oldest first so repeat visits share the original lead's creation date.
do $$
declare booking uuid;
begin
  for booking in
    select r.id from public.square_booking_records r join public.square_connections c on c.id=r.connection_id
    where r.status='CONFIRMED' and r.first_confirmed_at is not null and r.lead_linked_at is null
      and c.environment='production' and not c.booking_paused and c.disconnected_at is null
    order by r.booked_at,r.id
  loop
    update public.square_booking_records set version=version where id=booking;
  end loop;
end $$;
