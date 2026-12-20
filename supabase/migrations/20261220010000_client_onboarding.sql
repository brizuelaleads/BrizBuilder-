-- Client onboarding: reusable stacks of steps, and one run per client.
--
-- Starting a client copies the stack's steps, so editing a stack later never
-- changes a client who is already part-way through. Each run is one row with a
-- revision, so a client and the agency can work at once without losing a change.
--
-- Server-only, like square_connections: row level security is on with no
-- policies, and the API checks current membership before every read and write.

create table public.onboarding_stacks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  steps jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 40),
  revision integer not null default 1 check (revision > 0),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index onboarding_stacks_name_uidx
  on public.onboarding_stacks(organization_id, lower(name)) where archived_at is null;

create table public.client_onboardings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  client_id uuid not null,
  stack_name text not null,
  steps jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 40),
  revision integer not null default 1 check (revision > 0),
  -- Set once nothing is left for the client to do.
  client_done_at timestamptz,
  finished_at timestamptz,
  started_by_email text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint client_onboardings_organization_client_fkey foreign key (organization_id, client_id)
    references public.clients(organization_id, id) on delete cascade
);
create unique index client_onboardings_open_uidx
  on public.client_onboardings(organization_id, client_id) where finished_at is null;
create index client_onboardings_client_idx
  on public.client_onboardings(organization_id, client_id, created_at desc);

create table public.onboarding_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  meta_business_id text not null default '' check (meta_business_id ~ '^([0-9]{5,25})?$'),
  updated_at timestamptz not null default now()
);

alter table public.onboarding_stacks enable row level security;
alter table public.client_onboardings enable row level security;
alter table public.onboarding_settings enable row level security;
revoke all on table public.onboarding_stacks, public.client_onboardings, public.onboarding_settings
  from public, anon, authenticated;
grant select, insert, update on table public.onboarding_stacks, public.onboarding_settings to service_role;
grant select, insert, update, delete on table public.client_onboardings to service_role;

-- Three starting points. They are ordinary stacks: edit, copy or delete them.
insert into public.onboarding_stacks (organization_id, name, description, steps)
select organizations.id, starter.name, starter.description, starter.steps
from public.organizations
cross join (values
  (
    'Nail tech: website + Square',
    'A new website with Square booking built in.',
    $json$[
      {"id":"square","kind":"square","owner":"client","optional":false,"title":"Connect Square","help":"Sign in to Square and approve access, so we can put your booking on your new website."},
      {"id":"google","kind":"google_profile","owner":"client","optional":false,"title":"Connect your Google Business Profile","help":"Sign in with the Google account that manages your business on Google Maps, so we can look after your listing and reviews."},
      {"id":"ads","kind":"meta_access","owner":"client","optional":true,"title":"Give us access to Facebook Ads","help":"This lets us run your ads from our side. You never share your password."},
      {"id":"services","kind":"question","owner":"client","optional":false,"title":"What services do you want on your website?","help":"","choices":["Gel manicure","Acrylic set","Dip powder","Builder gel","Fills","Pedicure","Nail art","Removal"],"multiple":true},
      {"id":"look","kind":"question","owner":"client","optional":false,"title":"What look do you want?","help":"","choices":["Clean and simple","Soft and feminine","Bold and colorful","Dark and luxurious"],"multiple":false},
      {"id":"photos","kind":"question","owner":"client","optional":false,"title":"Share your logo and photos","help":"Paste a Google Drive, Dropbox or iCloud link with your logo and 10 to 20 of your best sets."},
      {"id":"style","kind":"question","owner":"client","optional":true,"title":"Any websites you love the look of?","help":"Paste one or two links and tell us what you like about them."},
      {"id":"domain","kind":"question","owner":"client","optional":false,"title":"Do you already have a web address?","help":"Tell us the address and where you bought it, like GoDaddy or Wix. If you don't have one, tell us a name you'd like."},
      {"id":"build","kind":"task","owner":"agency","optional":false,"title":"Build the website","help":""},
      {"id":"booking","kind":"task","owner":"agency","optional":false,"title":"Connect Square booking to the website","help":"Choose the booking location in Payments, then add their booking link to the site."},
      {"id":"tracking","kind":"task","owner":"agency","optional":false,"title":"Add the website to BrizBuilder","help":"Websites tab, so visits and leads are counted."},
      {"id":"launch","kind":"task","owner":"agency","optional":false,"title":"Test a booking and launch","help":""}
    ]$json$::jsonb
  ),
  (
    'Roofing company',
    'Leads from Google and Facebook. No Square.',
    $json$[
      {"id":"google","kind":"google_profile","owner":"client","optional":false,"title":"Connect your Google Business Profile","help":"Sign in with the Google account that manages your business on Google Maps, so we can look after your listing and reviews."},
      {"id":"ads","kind":"meta_access","owner":"client","optional":false,"title":"Give us access to Facebook Ads","help":"This lets us run your ads from our side. You never share your password."},
      {"id":"calendar","kind":"google_calendar","owner":"client","optional":true,"title":"Connect Google Calendar","help":"New estimates will show up on your own calendar."},
      {"id":"area","kind":"question","owner":"client","optional":false,"title":"Which cities do you work in?","help":"List the cities or zip codes you want jobs from, and any you don't."},
      {"id":"jobs","kind":"question","owner":"client","optional":false,"title":"What jobs do you want more of?","help":"","choices":["Full replacements","Repairs","Storm damage","Commercial","Inspections","Gutters"],"multiple":true},
      {"id":"trust","kind":"question","owner":"client","optional":false,"title":"License, insurance and warranty","help":"What can we say about your license, insurance and warranties? Homeowners look for this."},
      {"id":"photos","kind":"question","owner":"client","optional":false,"title":"Share your logo and job photos","help":"Paste a Google Drive, Dropbox or iCloud link. Before and after photos work best."},
      {"id":"phone","kind":"question","owner":"client","optional":false,"title":"Who answers new leads?","help":"Give us the name and phone number that should get calls and texts."},
      {"id":"calls","kind":"task","owner":"agency","optional":false,"title":"Set up call tracking","help":"Connections tab."},
      {"id":"page","kind":"task","owner":"agency","optional":false,"title":"Build the landing page","help":""},
      {"id":"launch","kind":"task","owner":"agency","optional":false,"title":"Test a lead and launch the ads","help":""}
    ]$json$::jsonb
  ),
  (
    'Google and ads only',
    'For a business that already has a website.',
    $json$[
      {"id":"google","kind":"google_profile","owner":"client","optional":false,"title":"Connect your Google Business Profile","help":"Sign in with the Google account that manages your business on Google Maps, so we can look after your listing and reviews."},
      {"id":"ads","kind":"meta_access","owner":"client","optional":false,"title":"Give us access to Facebook Ads","help":"This lets us run your ads from our side. You never share your password."},
      {"id":"square","kind":"square","owner":"client","optional":true,"title":"Connect Square","help":"Only if you use Square for bookings or payments."},
      {"id":"goal","kind":"question","owner":"client","optional":false,"title":"Which service do you most want to sell?","help":""},
      {"id":"capacity","kind":"question","owner":"client","optional":false,"title":"How many new customers a month can you take?","help":"","choices":["Up to 10","10 to 25","25 to 50","More than 50"],"multiple":false},
      {"id":"launch","kind":"task","owner":"agency","optional":false,"title":"Launch the first ads","help":""}
    ]$json$::jsonb
  )
) as starter(name, description, steps);
