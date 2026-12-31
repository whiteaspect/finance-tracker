-- Update 5: run this once in Supabase Dashboard > SQL Editor.
-- It only adds two columns to debts. No data is changed or deleted.

-- The account a debt is paid from, and how many scheduled payments have been made.
alter table public.debts add column if not exists account_id uuid references public.accounts(id) on delete set null;
alter table public.debts add column if not exists completed_terms integer not null default 0 check (completed_terms >= 0);

notify pgrst, 'reload schema';
