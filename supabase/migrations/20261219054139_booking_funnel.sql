-- Booking results on the Ads tab: what was spent, who visited, who tried to
-- book, who booked, and which of those bookings an ad platform verified.
-- Every number keeps its own source; nothing here is estimated.

-- 1. What Meta itself reports per ad per day, beyond spend: people whose
--    landing page loaded after a click, and the Schedule conversions Meta
--    credited to the ad (and the value sent with them).
alter table public.meta_ad_insights
  add column if not exists landing_page_views bigint not null default 0,
  add column if not exists schedules bigint not null default 0,
  add column if not exists schedule_value_cents bigint not null default 0;
alter table public.meta_ad_insights
  add constraint meta_ad_insights_landing_page_views_check check (landing_page_views >= 0),
  add constraint meta_ad_insights_schedules_check check (schedules >= 0),
  add constraint meta_ad_insights_schedule_value_check check (schedule_value_cents >= 0);

-- 2. A confirmed Square booking's value is the booked services' catalog price,
--    read once when it is confirmed. Null means unknown (no price access yet),
--    never zero. meta_status tracks the one Schedule event a booking may send.
alter table public.square_booking_records
  add column if not exists value_cents bigint,
  add column if not exists value_currency text,
  add column if not exists meta_status text;
alter table public.square_booking_records
  add constraint square_booking_value_check check (value_cents is null or value_cents >= 0),
  add constraint square_booking_currency_check check (value_currency is null or value_currency ~ '^[A-Z]{3}$'),
  add constraint square_booking_meta_status_check
    check (meta_status is null or meta_status in ('sending','sent','failed','skipped'));

-- 3. Sending confirmed bookings to Meta is a separate, explicit choice per
--    business. Off until someone with access turns it on.
alter table public.meta_conversion_credentials
  add column if not exists share_square_bookings boolean not null default false,
  -- Only bookings made after this moment are sent.
  add column if not exists share_square_bookings_since timestamptz;

-- 4. First-party website activity from the BrizBuilder snippet. A visitor is a
--    random id the browser made up; no IP address, user agent, name or contact
--    detail is stored. ad_platform is the paid source the visit arrived from
--    (kept by the browser for 30 days after an ad click).
create table if not exists public.website_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null,
  client_id uuid not null,
  website_id uuid not null references public.websites(id) on delete cascade,
  event_type text not null,
  visitor_id uuid not null,
  ad_platform text,
  occurred_at timestamptz not null default now(),
  constraint website_events_type_check check (event_type in ('page_view','booking_click')),
  constraint website_events_platform_check
    check (ad_platform is null or ad_platform in ('meta','google','tiktok','microsoft','other')),
  constraint website_events_organization_client_fk
    foreign key (organization_id, client_id)
    references public.clients(organization_id, id)
    on delete cascade
);
create index if not exists website_events_client_time_idx
  on public.website_events (organization_id, client_id, occurred_at desc);
alter table public.website_events enable row level security;
revoke all on table public.website_events from public, anon, authenticated;
grant select, insert, delete on table public.website_events to service_role;

-- Distinct visitors per day and source. Repeated page loads and repeated
-- clicks on Book by the same visitor on the same day count once.
create or replace view public.website_event_days
with (security_invoker = true) as
select
  organization_id,
  client_id,
  (occurred_at at time zone 'UTC')::date as day,
  coalesce(ad_platform, 'none') as ad_platform,
  count(distinct visitor_id) filter (where event_type = 'page_view') as visitors,
  count(distinct visitor_id) filter (where event_type = 'booking_click') as booking_attempts
from public.website_events
group by 1, 2, 3, 4;
revoke all on table public.website_event_days from public, anon, authenticated;
grant select on table public.website_event_days to service_role;

-- 5. Spend on platforms BrizBuilder does not read automatically (Google,
--    TikTok, flyers...), entered by hand so cost per booking covers all ads.
create table if not exists public.ad_spend_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  client_id uuid not null,
  platform text not null,
  spent_on date not null,
  amount_cents bigint not null,
  note text,
  created_by text not null,
  created_at timestamptz not null default now(),
  constraint ad_spend_entries_platform_check
    check (platform in ('google','tiktok','microsoft','nextdoor','yelp','other')),
  constraint ad_spend_entries_amount_check check (amount_cents > 0 and amount_cents <= 100000000),
  constraint ad_spend_entries_note_check check (note is null or char_length(note) <= 120),
  constraint ad_spend_entries_organization_client_fk
    foreign key (organization_id, client_id)
    references public.clients(organization_id, id)
    on delete cascade
);
create index if not exists ad_spend_entries_client_date_idx
  on public.ad_spend_entries (organization_id, client_id, spent_on desc);
alter table public.ad_spend_entries enable row level security;
revoke all on table public.ad_spend_entries from public, anon, authenticated;
grant select, insert, delete on table public.ad_spend_entries to service_role;
