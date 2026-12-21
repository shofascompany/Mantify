-- Mantify accounts on Supabase.
-- Paste all of this into your Supabase project: SQL Editor > New query > Run. Running it again is safe.
--
-- Three tables, each row belonging to one account. Row Level Security lets a signed-in person read
-- and change only their own rows; people who are not signed in can't read anything.

-- Name and profile photo.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 60),
  -- a small photo (data URL made by the app, max ~90 KB) or a Google photo address
  picture text check (
    picture is null
    or (char_length(picture) <= 120000 and picture ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$')
    or (char_length(picture) <= 2000 and picture ~ '^https://[^\s"<>]+$')
  ),
  color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Playlists, Liked Songs, the Downloads list and followed artists. rev goes up by one with every save,
-- so two devices saving at once never overwrite each other (the second one merges and saves again).
create table if not exists public.libraries (
  user_id uuid primary key references auth.users (id) on delete cascade,
  rev integer not null default 1,
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) <= 8000000),
  updated_at timestamptz not null default now()
);

-- What each device played in a year. Wrapped adds up all of an account's devices.
create table if not exists public.listening (
  user_id uuid not null references auth.users (id) on delete cascade,
  year integer not null check (year between 2000 and 2200),
  device text not null check (char_length(device) between 8 and 64),
  data jsonb not null check (pg_column_size(data) <= 4000000),
  updated_at timestamptz not null default now(),
  primary key (user_id, year, device)
);

-- The account's devices: which one is playing now, and a mailbox for a control sent from another of
-- your devices (Mantify's "connect"). A device keeps its row fresh while open and runs any command
-- left for it, then clears it. All rows belong to the one account, so your devices can control each
-- other (same user_id) but no one else's.
create table if not exists public.presence (
  user_id uuid not null references auth.users (id) on delete cascade,
  device text not null check (char_length(device) between 8 and 64),
  name text not null default '' check (char_length(name) <= 80),
  kind text check (kind is null or kind in ('phone', 'tablet', 'computer')),
  playing boolean not null default false,
  title text check (title is null or char_length(title) <= 300),
  artist text check (artist is null or char_length(artist) <= 300),
  command jsonb check (command is null or pg_column_size(command) <= 2000),
  command_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, device)
);

alter table public.profiles enable row level security;
alter table public.libraries enable row level security;
alter table public.listening enable row level security;
alter table public.presence enable row level security;

drop policy if exists "Own profile" on public.profiles;
create policy "Own profile" on public.profiles for all to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "Own library" on public.libraries;
create policy "Own library" on public.libraries for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "Own listening" on public.listening;
create policy "Own listening" on public.listening for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "Own presence" on public.presence;
create policy "Own presence" on public.presence for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.profiles, public.libraries, public.listening, public.presence from anon;
grant select, insert, update, delete on public.profiles, public.libraries, public.listening, public.presence to authenticated;
