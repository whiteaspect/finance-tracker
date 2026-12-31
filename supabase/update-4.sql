-- Update 4: run this once in Supabase Dashboard > SQL Editor.
-- It only allows new repeat choices. No data is changed or deleted.

-- Let a schedule repeat every set number of days, stored as "days:28" (1 to 999).
alter table public.recurring_payments drop constraint if exists recurring_payments_period_check;
alter table public.recurring_payments add constraint recurring_payments_period_check check (
  period in ('daily','weekly','biweekly','every3weeks','monthly','bimonthly','quarterly','sixmonthly','yearly')
  or period ~ '^days:[1-9][0-9]{0,2}$'
);

notify pgrst, 'reload schema';
