-- Update 1: run this once in Supabase Dashboard > SQL Editor.
-- It only loosens one rule and adds one empty column. No data is changed or deleted.

-- Allow recurring payments with no end date (such as rent).
alter table public.recurring_payments alter column terms drop not null;

-- Store the amount received when a transfer is between two currencies.
alter table public.transfers add column if not exists to_amount numeric(16,2) check (to_amount > 0);

notify pgrst, 'reload schema';
