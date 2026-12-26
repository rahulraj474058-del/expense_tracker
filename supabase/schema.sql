-- PocketTrack cloud database schema
-- Run this entire script in Supabase Dashboard -> SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 60),
  amount numeric(12,2) not null check (amount > 0 and amount <= 10000000),
  date date not null,
  category text not null check (category in ('Food','Transport','Shopping','Bills','Health','Entertainment','Education','Other')),
  note text not null default '' check (char_length(note) <= 140),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists expenses_user_date_idx on public.expenses(user_id, date desc);

alter table public.expenses enable row level security;
drop policy if exists "Users can read own expenses" on public.expenses;
create policy "Users can read own expenses" on public.expenses for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users can add own expenses" on public.expenses;
create policy "Users can add own expenses" on public.expenses for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users can update own expenses" on public.expenses;
create policy "Users can update own expenses" on public.expenses for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete own expenses" on public.expenses;
create policy "Users can delete own expenses" on public.expenses for delete to authenticated using (auth.uid() = user_id);

create table if not exists public.monthly_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  month date not null,
  amount numeric(12,2) not null check (amount > 0 and amount <= 100000000),
  updated_at timestamptz not null default now(),
  unique(user_id, month)
);

alter table public.monthly_budgets enable row level security;
drop policy if exists "Users can read own budgets" on public.monthly_budgets;
create policy "Users can read own budgets" on public.monthly_budgets for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users can add own budgets" on public.monthly_budgets;
create policy "Users can add own budgets" on public.monthly_budgets for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users can update own budgets" on public.monthly_budgets;
create policy "Users can update own budgets" on public.monthly_budgets for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete own budgets" on public.monthly_budgets;
create policy "Users can delete own budgets" on public.monthly_budgets for delete to authenticated using (auth.uid() = user_id);
