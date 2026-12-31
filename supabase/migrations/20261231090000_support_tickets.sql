-- Technical-issue tickets, replacing the team's returns spreadsheet.
-- Additive only. Production deployments do not run migrations automatically;
-- apply this before merging the release that shows the Tickets pages.
create extension if not exists pgcrypto;

create table if not exists support_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_number bigint generated always as identity unique,
  order_id uuid references orders(id) on delete set null,
  -- Kept as typed, so a case with an unknown or partial order number still fits.
  order_number text,
  customer_name text,
  phone text,
  alternate_phone text,
  email text,
  bike_model text,
  part text not null default 'kit' check (part in ('kit', 'module', 'switch', 'harness', 'other')),
  issue text not null check (length(btrim(issue)) > 0),
  issue_type text not null default 'other',
  priority text not null default 'normal' check (priority in ('urgent', 'high', 'normal')),
  status text not null default 'new' check (status in ('new', 'in_progress', 'waiting_customer', 'waiting_part', 'resolved', 'dismissed')),
  assigned_user_id uuid references users(id) on delete set null,
  replacement_status text not null default 'undecided' check (replacement_status in ('undecided', 'pending', 'booked', 'shipped', 'delivered', 'not_necessary')),
  replacement_awb text,
  return_status text not null default 'undecided' check (return_status in ('undecided', 'pending', 'booked', 'shipped', 'delivered', 'not_necessary')),
  return_awb text,
  verified boolean not null default false,
  -- Reported in a chat we could not match to a paid order.
  needs_check boolean not null default false,
  cause text,
  resolution text,
  resolved_at timestamptz,
  chatwoot_conversation_id text,
  source text not null default 'manual' check (source in ('manual', 'chatwoot', 'import')),
  import_key text unique,
  -- Null only for imported cases whose date was never written down.
  reported_at timestamptz default now(),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists support_ticket_events (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references support_tickets(id) on delete cascade,
  event_type text not null check (event_type in ('created', 'changed', 'note', 'call')),
  body text,
  changes jsonb not null default '[]'::jsonb,
  actor_user_id uuid references users(id) on delete set null,
  actor_name text,
  -- The Chatwoot message a note came from, so a resend is never recorded twice.
  external_key text unique,
  created_at timestamptz not null default now()
);

create index if not exists idx_support_tickets_status on support_tickets(status, priority);
create index if not exists idx_support_tickets_order on support_tickets(order_id);
-- One open automatic ticket per chat, even if two reports arrive together.
create unique index if not exists idx_support_tickets_open_chat on support_tickets(chatwoot_conversation_id)
  where source = 'chatwoot' and status not in ('resolved', 'dismissed');
create index if not exists idx_support_tickets_chat on support_tickets(chatwoot_conversation_id);
create index if not exists idx_support_ticket_events_ticket on support_ticket_events(ticket_id, created_at desc);

-- Tickets hold customer contact details: only the Ops server reads or writes them.
alter table support_tickets enable row level security;
alter table support_ticket_events enable row level security;
revoke all on support_tickets, support_ticket_events from anon, authenticated;
grant all on support_tickets, support_ticket_events to service_role;
grant usage, select on all sequences in schema public to service_role;

notify pgrst, 'reload schema';
