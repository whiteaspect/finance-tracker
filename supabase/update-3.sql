-- Update 3: run this once in Supabase Dashboard > SQL Editor.
-- It adds one empty column and allows a new type of schedule. No data is changed or deleted.

-- Let a schedule be a regular transfer between two of your accounts.
alter table public.recurring_payments add column if not exists to_account_id uuid references public.accounts(id) on delete cascade;
alter table public.recurring_payments drop constraint if exists recurring_payments_kind_check;
alter table public.recurring_payments add constraint recurring_payments_kind_check check (kind in ('expense','income','transfer'));
alter table public.recurring_payments drop constraint if exists recurring_payments_transfer_check;
alter table public.recurring_payments add constraint recurring_payments_transfer_check check (kind <> 'transfer' or (to_account_id is not null and to_account_id <> account_id));

notify pgrst, 'reload schema';
