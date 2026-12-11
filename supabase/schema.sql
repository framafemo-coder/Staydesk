-- StayDesk schema for Supabase (Postgres).
-- How to use: Supabase dashboard > SQL Editor > New query > paste this whole file > Run.
-- It is safe to read top to bottom: tables, then helper functions, then Row Level Security
-- (who may see or change which rows), then storage buckets for photos and documents.
--
-- Accounts are handled by Supabase Auth (auth.users: email + password, hashing, sessions).
-- public.profiles adds the StayDesk details (role, name, phone) to each Auth user.

-- ============ 1. TABLES ============

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('landlord','student')),
  name text not null,
  email text not null,
  phone text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.properties (
  id bigint generated always as identity primary key,
  landlord_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  area text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.rooms (
  id bigint generated always as identity primary key,
  property_id bigint not null references public.properties(id) on delete cascade,
  no text not null,
  type text not null check (type in ('Single','En-suite','Studio','Shared')),
  rent integer not null check (rent >= 0),
  status text not null default 'vacant' check (status in ('vacant','occupied','maintenance')),
  listed boolean not null default false,
  photo_path text,                       -- file path in the room-photos storage bucket
  unique (property_id, no)
);

create table if not exists public.room_items (
  room_id bigint not null references public.rooms(id) on delete cascade,
  idx integer not null check (idx >= 0),  -- 0 bed, 1 desk, 2 wardrobe, 3 window, 4 keys
  cond text not null check (cond in ('Good','Fair','Poor')),
  primary key (room_id, idx)
);

create table if not exists public.leases (
  id bigint generated always as identity primary key,
  room_id bigint not null references public.rooms(id) on delete cascade,
  student_id uuid references public.profiles(id) on delete set null,
  name text not null,
  funding text not null check (funding in ('Parent-paid','NSFAS','Bursary','Self-paid')),
  start_date date not null default current_date,
  end_date date,
  status text not null default 'active' check (status in ('active','ended')),
  created_at timestamptz not null default now()
);
create unique index if not exists one_active_lease_per_room on public.leases(room_id) where status = 'active';

create table if not exists public.payments (
  id bigint generated always as identity primary key,
  lease_id bigint not null references public.leases(id) on delete cascade,
  period text not null check (period ~ '^\d{4}-\d{2}$'),   -- e.g. 2026-11
  amount_due integer not null check (amount_due >= 0),
  due_date date not null,
  amount_paid integer not null default 0 check (amount_paid >= 0),
  status text not null default 'due' check (status in ('due','reported','partial','paid')),
  reported_at timestamptz,
  paid_at timestamptz,
  unique (lease_id, period)
);

create table if not exists public.reminders (
  id bigint generated always as identity primary key,
  payment_id bigint not null references public.payments(id) on delete cascade,
  channel text not null,
  to_phone text not null default '',
  message text not null,
  delivery text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.applications (
  id bigint generated always as identity primary key,
  room_id bigint not null references public.rooms(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  funding text not null check (funding in ('Parent-paid','NSFAS','Bursary','Self-paid')),
  phone text not null default '',
  move_in date,
  message text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  note text not null default '',
  lease_id bigint references public.leases(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists one_pending_application on public.applications(room_id, student_id) where status = 'pending';

create table if not exists public.issues (
  id bigint generated always as identity primary key,
  property_id bigint not null references public.properties(id) on delete cascade,
  room_id bigint references public.rooms(id) on delete set null,
  reporter_id uuid references public.profiles(id) on delete set null,
  title text not null,
  details text not null default '',
  priority text not null check (priority in ('Low','Medium','High')),
  status text not null default 'new' check (status in ('new','progress','done')),
  created_at timestamptz not null default now()
);

create table if not exists public.assets (
  id bigint generated always as identity primary key,
  property_id bigint not null references public.properties(id) on delete cascade,
  name text not null,
  category text not null,
  cond text not null check (cond in ('Good','Fair','Poor')),
  checked_at date not null default current_date
);

create table if not exists public.stock (
  id bigint generated always as identity primary key,
  landlord_id uuid not null references public.profiles(id) on delete cascade,
  property_id bigint references public.properties(id) on delete cascade,
  name text not null,
  qty integer not null check (qty >= 0),
  min_qty integer not null check (min_qty >= 0)
);

create table if not exists public.documents (
  id bigint generated always as identity primary key,
  lease_id bigint not null references public.leases(id) on delete cascade,
  kind text not null check (kind in ('lease','id','deposit')),
  original_name text not null,
  storage_path text not null,            -- file path in the tenant-documents storage bucket
  mime text not null,
  size integer not null,
  uploaded_at timestamptz not null default now(),
  unique (lease_id, kind)
);

create index if not exists idx_properties_landlord on public.properties(landlord_id);
create index if not exists idx_rooms_property on public.rooms(property_id);
create index if not exists idx_leases_student on public.leases(student_id);
create index if not exists idx_leases_room on public.leases(room_id);
create index if not exists idx_payments_lease on public.payments(lease_id);
create index if not exists idx_applications_room on public.applications(room_id);
create index if not exists idx_applications_student on public.applications(student_id);
create index if not exists idx_issues_property on public.issues(property_id);
create index if not exists idx_assets_property on public.assets(property_id);
create index if not exists idx_stock_landlord on public.stock(landlord_id);

-- ============ 2. NEW ACCOUNTS ============
-- When someone signs up with supabase.auth.signUp({ email, password, options: { data: { role, name, phone } } })
-- a profile row is created automatically. Only 'student' and 'landlord' are accepted.

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, role, name, email, phone)
  values (
    new.id,
    case when new.raw_user_meta_data->>'role' = 'landlord' then 'landlord' else 'student' end,
    coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''), split_part(new.email, '@', 1)),
    new.email,
    coalesce(new.raw_user_meta_data->>'phone', '')
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============ 3. ACCESS HELPERS ============
-- security definer so the policies below can look across tables without recursing.

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.owns_property(pid bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.properties where id = pid and landlord_id = auth.uid())
$$;

create or replace function public.owns_room(rid bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.rooms r join public.properties p on p.id = r.property_id
                 where r.id = rid and p.landlord_id = auth.uid())
$$;

create or replace function public.owns_lease(lid bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.leases l join public.rooms r on r.id = l.room_id
                 join public.properties p on p.id = r.property_id
                 where l.id = lid and p.landlord_id = auth.uid())
$$;

create or replace function public.is_my_lease(lid bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.leases where id = lid and student_id = auth.uid())
$$;

-- ============ 4. ROW LEVEL SECURITY ============
-- Landlords see and change only their own properties and everything under them.
-- Students see only their own applications, lease, payments, documents and fault reports.
-- Anyone (even signed out) may see rooms that are vacant and listed: the vacancy board.

alter table public.profiles     enable row level security;
alter table public.properties   enable row level security;
alter table public.rooms        enable row level security;
alter table public.room_items   enable row level security;
alter table public.leases       enable row level security;
alter table public.payments     enable row level security;
alter table public.reminders    enable row level security;
alter table public.applications enable row level security;
alter table public.issues       enable row level security;
alter table public.assets       enable row level security;
alter table public.stock        enable row level security;
alter table public.documents    enable row level security;

-- profiles: your own row; a landlord can also read the students who applied to or rent from them
create policy profiles_self_read on public.profiles for select using (id = auth.uid());
create policy profiles_self_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid() and role = public.my_role());
create policy profiles_landlord_reads_students on public.profiles for select using (
  exists (select 1 from public.applications a where a.student_id = profiles.id and public.owns_room(a.room_id))
  or exists (select 1 from public.leases l where l.student_id = profiles.id and public.owns_room(l.room_id))
);

-- properties
create policy properties_owner_all on public.properties for all
  using (landlord_id = auth.uid()) with check (landlord_id = auth.uid() and public.my_role() = 'landlord');
create policy properties_public_when_listed on public.properties for select using (
  exists (select 1 from public.rooms r where r.property_id = properties.id and r.listed and r.status = 'vacant')
  or exists (select 1 from public.leases l join public.rooms r on r.id = l.room_id
             where r.property_id = properties.id and l.student_id = auth.uid())
);

-- rooms
create policy rooms_owner_all on public.rooms for all
  using (public.owns_property(property_id)) with check (public.owns_property(property_id));
create policy rooms_vacancy_board on public.rooms for select using (listed and status = 'vacant');
create policy rooms_my_room on public.rooms for select using (
  exists (select 1 from public.leases l where l.room_id = rooms.id and l.student_id = auth.uid() and l.status = 'active')
);

-- room_items
create policy room_items_owner_all on public.room_items for all
  using (public.owns_room(room_id)) with check (public.owns_room(room_id));
create policy room_items_my_room on public.room_items for select using (
  exists (select 1 from public.leases l where l.room_id = room_items.room_id and l.student_id = auth.uid() and l.status = 'active')
);

-- leases
create policy leases_owner_all on public.leases for all
  using (public.owns_room(room_id)) with check (public.owns_room(room_id));
create policy leases_student_read on public.leases for select using (student_id = auth.uid());

-- payments: the student may only read, and report a payment through report_rent_paid() below
create policy payments_owner_all on public.payments for all
  using (public.owns_lease(lease_id)) with check (public.owns_lease(lease_id));
create policy payments_student_read on public.payments for select using (public.is_my_lease(lease_id));

-- reminders (landlord only)
create policy reminders_owner_all on public.reminders for all using (
  exists (select 1 from public.payments p where p.id = reminders.payment_id and public.owns_lease(p.lease_id))
) with check (
  exists (select 1 from public.payments p where p.id = reminders.payment_id and public.owns_lease(p.lease_id))
);

-- applications
create policy applications_student_read on public.applications for select using (student_id = auth.uid());
create policy applications_student_apply on public.applications for insert with check (
  student_id = auth.uid() and public.my_role() = 'student' and status = 'pending'
  and exists (select 1 from public.rooms r where r.id = room_id and r.listed and r.status = 'vacant')
);
create policy applications_student_withdraw on public.applications for delete using (student_id = auth.uid() and status = 'pending');
create policy applications_owner_read on public.applications for select using (public.owns_room(room_id));
create policy applications_owner_update on public.applications for update
  using (public.owns_room(room_id)) with check (public.owns_room(room_id));

-- issues: landlords manage their own; students report faults for their own room
create policy issues_owner_all on public.issues for all
  using (public.owns_property(property_id)) with check (public.owns_property(property_id));
create policy issues_student_read on public.issues for select using (reporter_id = auth.uid());
create policy issues_student_report on public.issues for insert with check (
  reporter_id = auth.uid() and status = 'new' and room_id is not null
  and exists (select 1 from public.leases l join public.rooms r on r.id = l.room_id
              where l.student_id = auth.uid() and l.status = 'active' and l.room_id = issues.room_id and r.property_id = issues.property_id)
);

-- assets and stock (landlord only)
create policy assets_owner_all on public.assets for all
  using (public.owns_property(property_id)) with check (public.owns_property(property_id));
create policy stock_owner_all on public.stock for all
  using (landlord_id = auth.uid()) with check (landlord_id = auth.uid() and (property_id is null or public.owns_property(property_id)));

-- documents: the student uploads and reads their own; their landlord reads (and may remove)
create policy documents_student_all on public.documents for all
  using (public.is_my_lease(lease_id)) with check (public.is_my_lease(lease_id));
create policy documents_owner_read on public.documents for select using (public.owns_lease(lease_id));
create policy documents_owner_delete on public.documents for delete using (public.owns_lease(lease_id));

-- ============ 5. ACTIONS THAT NEED MORE THAN ONE STEP ============
-- Called from the website with supabase.rpc('name', { ... }).

-- Student tells the landlord they have paid this month's rent.
create or replace function public.report_rent_paid() returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.payments p set status = 'reported', reported_at = now()
  from public.leases l
  where p.lease_id = l.id and l.student_id = auth.uid() and l.status = 'active'
    and p.period = to_char(current_date, 'YYYY-MM') and p.status = 'due';
end $$;

-- Landlord approves an application: lease created, room occupied and unlisted,
-- other pending applications for the room declined. All or nothing.
create or replace function public.approve_application(app_id bigint, lease_end date default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare a public.applications; rm public.rooms; sname text; lid bigint;
begin
  select * into a from public.applications where id = app_id for update;
  if not found or not public.owns_room(a.room_id) then raise exception 'Application not found'; end if;
  if a.status <> 'pending' then raise exception 'This application was already answered'; end if;
  select * into rm from public.rooms where id = a.room_id for update;
  if rm.status <> 'vacant' then raise exception 'That room is no longer vacant'; end if;
  select name into sname from public.profiles where id = a.student_id;
  insert into public.leases (room_id, student_id, name, funding, start_date, end_date)
  values (rm.id, a.student_id, sname, a.funding, current_date,
          coalesce(lease_end, make_date(extract(year from current_date)::int + case when extract(month from current_date) = 12 then 1 else 0 end, 12, 31)))
  returning id into lid;
  update public.rooms set status = 'occupied', listed = false where id = rm.id;
  update public.applications set status = 'approved', lease_id = lid where id = a.id;
  update public.applications set status = 'declined', note = 'This room was let to another applicant.'
   where room_id = rm.id and status = 'pending' and id <> a.id;
  return lid;
end $$;

-- Landlord adds a tenant directly (no student account) or moves one out.
create or replace function public.add_tenant(p_room bigint, p_name text, p_funding text, p_end date default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare lid bigint;
begin
  if not public.owns_room(p_room) then raise exception 'Room not found'; end if;
  if (select status from public.rooms where id = p_room) <> 'vacant' then raise exception 'That room is not vacant'; end if;
  insert into public.leases (room_id, name, funding, end_date) values (p_room, p_name, p_funding, p_end) returning id into lid;
  update public.rooms set status = 'occupied', listed = false where id = p_room;
  return lid;
end $$;

create or replace function public.move_out(p_lease bigint) returns void
language plpgsql security definer set search_path = public as $$
declare rid bigint;
begin
  if not public.owns_lease(p_lease) then raise exception 'Tenant not found'; end if;
  update public.leases set status = 'ended', end_date = current_date where id = p_lease and status = 'active' returning room_id into rid;
  if rid is not null then update public.rooms set status = 'vacant', listed = false where id = rid; end if;
end $$;

-- Creates this month's rent line for every active lease that does not have one yet.
-- The dashboard calls this when it opens. Due on the 1st, or on the lease start date in the first month.
create or replace function public.ensure_rent_period(p_period text default to_char(current_date, 'YYYY-MM')) returns void
language sql security definer set search_path = public as $$
  insert into public.payments (lease_id, period, amount_due, due_date)
  select l.id, p_period, r.rent, greatest(l.start_date, (p_period || '-01')::date)
  from public.leases l join public.rooms r on r.id = l.room_id
  join public.properties pr on pr.id = r.property_id
  where l.status = 'active'
    and (pr.landlord_id = auth.uid() or l.student_id = auth.uid())
    and to_char(l.start_date, 'YYYY-MM') <= p_period
    and (l.end_date is null or to_char(l.end_date, 'YYYY-MM') >= p_period)
  on conflict (lease_id, period) do nothing
$$;

-- ============ 6. FILE STORAGE ============
-- room-photos: public to read (they appear on the vacancy board); only the owner landlord writes.
-- tenant-documents: private. Files live under <lease_id>/<kind>.<ext>.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('room-photos', 'room-photos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tenant-documents', 'tenant-documents', false, 10485760, array['application/pdf','image/jpeg','image/png'])
on conflict (id) do nothing;

-- room photos are stored as <room_id>/<file>
create policy room_photos_owner_write on storage.objects for all to authenticated
  using (bucket_id = 'room-photos' and public.owns_room(((storage.foldername(name))[1])::bigint))
  with check (bucket_id = 'room-photos' and public.owns_room(((storage.foldername(name))[1])::bigint));

create policy tenant_docs_student on storage.objects for all to authenticated
  using (bucket_id = 'tenant-documents' and public.is_my_lease(((storage.foldername(name))[1])::bigint))
  with check (bucket_id = 'tenant-documents' and public.is_my_lease(((storage.foldername(name))[1])::bigint));

create policy tenant_docs_landlord_read on storage.objects for select to authenticated
  using (bucket_id = 'tenant-documents' and public.owns_lease(((storage.foldername(name))[1])::bigint));
