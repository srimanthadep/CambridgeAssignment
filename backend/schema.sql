create table if not exists public.recall_calls (
 owner_id uuid not null default auth.uid() references auth.users on delete cascade,
 call_id text not null, data jsonb not null, primary key(owner_id,call_id)
);
alter table public.recall_calls enable row level security;
revoke all on public.recall_calls from public, anon;
grant select,insert,update,delete on public.recall_calls to authenticated;
drop policy if exists own_calls on public.recall_calls;
create policy own_calls on public.recall_calls for all to authenticated
 using (auth.uid()=owner_id) with check (auth.uid()=owner_id);

create table if not exists public.recall_briefs (
 owner_id uuid not null default auth.uid() references auth.users on delete cascade,
 investor_id text not null, data jsonb not null, primary key(owner_id,investor_id)
);
alter table public.recall_briefs enable row level security;
revoke all on public.recall_briefs from public, anon;
grant select,insert,update,delete on public.recall_briefs to authenticated;
drop policy if exists own_briefs on public.recall_briefs;
create policy own_briefs on public.recall_briefs for all to authenticated
 using (auth.uid()=owner_id) with check (auth.uid()=owner_id);

create table if not exists public.cambridge_usernames (
 username text primary key check (username ~ '^[a-z0-9_]{3,32}$'),
 user_id uuid not null unique references auth.users(id) on delete cascade,
 email text not null
);
alter table public.cambridge_usernames enable row level security;
revoke all on public.cambridge_usernames from public, anon, authenticated;
grant select, insert, update, delete on public.cambridge_usernames to service_role;

insert into storage.buckets (id, name, public)
values ('cambridge-artifacts', 'cambridge-artifacts', false)
on conflict (id) do update set public = false;
