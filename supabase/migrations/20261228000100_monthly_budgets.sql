-- PocketTrack monthly budgets: one row per user and calendar month.
create table if not exists public.monthly_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  budget_month text not null check (budget_month ~ '^\\d{4}-\\d{2}$'),
  amount numeric(12,2) not null check (amount > 0 and amount <= 100000000),
  updated_at timestamptz not null default now(),
  constraint monthly_budgets_user_month_unique unique (user_id, budget_month)
);

alter table public.monthly_budgets enable row level security;

drop policy if exists "Users can read their own monthly budgets" on public.monthly_budgets;
create policy "Users can read their own monthly budgets"
  on public.monthly_budgets for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own monthly budgets" on public.monthly_budgets;
create policy "Users can insert their own monthly budgets"
  on public.monthly_budgets for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own monthly budgets" on public.monthly_budgets;
create policy "Users can update their own monthly budgets"
  on public.monthly_budgets for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update on public.monthly_budgets to authenticated;
