-- Update 2: run this once in Supabase Dashboard > SQL Editor.
-- It only adds three empty columns. No data is changed or deleted.

-- Remember which debt a transaction paid, and how much came off that debt.
alter table public.transactions add column if not exists debt_id uuid references public.debts(id) on delete set null;
alter table public.transactions add column if not exists debt_amount numeric(16,2) check (debt_amount >= 0);

-- Let a recurring payment (such as a loan repayment) pay off a debt.
alter table public.recurring_payments add column if not exists debt_id uuid references public.debts(id) on delete set null;

notify pgrst, 'reload schema';
