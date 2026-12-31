-- Run this entire file in Supabase Dashboard > SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'bank' check (kind in ('bank','cash','savings','other')),
  currency text not null default 'AUD',
  opening_balance numeric(16,2) not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  kind text not null check (kind in ('income','expense')),
  amount numeric(16,2) not null check (amount > 0),
  currency text not null,
  category text not null default 'General',
  description text not null default '',
  occurred_on date not null,
  created_at timestamptz not null default now()
);

create table if not exists public.transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  from_account_id uuid not null references public.accounts(id) on delete cascade,
  to_account_id uuid not null references public.accounts(id) on delete cascade,
  amount numeric(16,2) not null check (amount > 0),
  currency text not null,
  occurred_on date not null,
  description text not null default '',
  created_at timestamptz not null default now(),
  check (from_account_id <> to_account_id)
);

create table if not exists public.recurring_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  account_id uuid not null references public.accounts(id) on delete cascade,
  kind text not null default 'expense' check (kind in ('expense','income')),
  currency text not null,
  total_amount numeric(16,2),
  regular_amount numeric(16,2) not null check (regular_amount >= 0),
  final_amount numeric(16,2),
  terms integer check (terms > 0),
  start_date date not null,
  period text not null check (period in ('daily','weekly','biweekly','every3weeks','monthly','bimonthly','quarterly','sixmonthly','yearly')),
  category text not null default 'Bills',
  description text not null default '',
  completed_terms integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  currency text not null,
  original_amount numeric(16,2) not null,
  remaining_amount numeric(16,2) not null,
  interest_rate numeric(8,4) not null default 0,
  regular_payment numeric(16,2) not null default 0,
  final_payment numeric(16,2),
  terms integer,
  start_date date,
  period text,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  base_currency text not null default 'AUD',
  updated_at timestamptz not null default now()
);

alter table public.accounts enable row level security;
alter table public.transactions enable row level security;
alter table public.transfers enable row level security;
alter table public.recurring_payments enable row level security;
alter table public.debts enable row level security;
alter table public.settings enable row level security;

do $$ declare t text; begin
  foreach t in array array['accounts','transactions','transfers','recurring_payments','debts','settings'] loop
    execute format('drop policy if exists "Users manage own %I" on public.%I', t, t);
    execute format('create policy "Users manage own %I" on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)', t, t);
  end loop;
end $$;

-- Allow signed-in users to reach these tables through the Supabase Data API.
-- (Newer Supabase projects no longer do this automatically.)
-- Row Level Security above still limits each user to their own rows.
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.accounts, public.transactions, public.transfers,
  public.recurring_payments, public.debts, public.settings
to authenticated;

-- Included from update-1.sql, so this file is always complete.

-- Allow recurring payments with no end date (such as rent).
alter table public.recurring_payments alter column terms drop not null;

-- Store the amount received when a transfer is between two currencies.
alter table public.transfers add column if not exists to_amount numeric(16,2) check (to_amount > 0);

notify pgrst, 'reload schema';

-- Included from update-2.sql, so this file is always complete.

-- Remember which debt a transaction paid, and how much came off that debt.
alter table public.transactions add column if not exists debt_id uuid references public.debts(id) on delete set null;
alter table public.transactions add column if not exists debt_amount numeric(16,2) check (debt_amount >= 0);

-- Let a recurring payment (such as a loan repayment) pay off a debt.
alter table public.recurring_payments add column if not exists debt_id uuid references public.debts(id) on delete set null;

notify pgrst, 'reload schema';

-- Included from update-3.sql, so this file is always complete.
-- Let a schedule be a regular transfer between two of your accounts.
alter table public.recurring_payments add column if not exists to_account_id uuid references public.accounts(id) on delete cascade;
alter table public.recurring_payments drop constraint if exists recurring_payments_kind_check;
alter table public.recurring_payments add constraint recurring_payments_kind_check check (kind in ('expense','income','transfer'));
alter table public.recurring_payments drop constraint if exists recurring_payments_transfer_check;
alter table public.recurring_payments add constraint recurring_payments_transfer_check check (kind <> 'transfer' or (to_account_id is not null and to_account_id <> account_id));

notify pgrst, 'reload schema';

-- Included from update-4.sql, so this file is always complete.
-- Let a schedule repeat every set number of days, stored as "days:28" (1 to 999).
alter table public.recurring_payments drop constraint if exists recurring_payments_period_check;
alter table public.recurring_payments add constraint recurring_payments_period_check check (
  period in ('daily','weekly','biweekly','every3weeks','monthly','bimonthly','quarterly','sixmonthly','yearly')
  or period ~ '^days:[1-9][0-9]{0,2}$'
);

notify pgrst, 'reload schema';

-- Included from update-5.sql, so this file is always complete.
-- The account a debt is paid from, and how many scheduled payments have been made.
alter table public.debts add column if not exists account_id uuid references public.accounts(id) on delete set null;
alter table public.debts add column if not exists completed_terms integer not null default 0 check (completed_terms >= 0);

notify pgrst, 'reload schema';
