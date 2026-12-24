create table if not exists public.cambridge_mcp_grants (
  id text primary key,
  payload text not null,
  expires bigint not null
);
alter table public.cambridge_mcp_grants enable row level security;
revoke all on public.cambridge_mcp_grants from public, anon, authenticated;
grant select, insert, delete on public.cambridge_mcp_grants to service_role;
create index if not exists cambridge_mcp_expiry on public.cambridge_mcp_grants(expires);
