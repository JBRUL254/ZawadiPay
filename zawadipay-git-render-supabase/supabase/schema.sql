-- ZawadiPay starter schema. Run in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text not null default '',
  phone text not null default '',
  address text not null default '',
  referral_code text unique,
  created_at timestamptz not null default now()
);

create table if not exists public.wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_type text not null check (entry_type in ('deposit','withdrawal','referral_reward','loan_disbursement','loan_repayment','adjustment')),
  amount_kes numeric(14,2) not null check (amount_kes <> 0),
  status text not null default 'posted' check (status in ('pending','posted','reversed','failed')),
  provider_reference text unique,
  description text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references auth.users(id) on delete cascade,
  referred_user_id uuid unique references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','qualified','rejected')),
  reward_kes numeric(10,2) not null default 100 check (reward_kes >= 0),
  created_at timestamptz not null default now(),
  qualified_at timestamptz,
  check (referrer_id <> referred_user_id)
);

alter table public.profiles enable row level security;
alter table public.wallet_ledger enable row level security;
alter table public.referrals enable row level security;

drop policy if exists "Profile owner reads own profile" on public.profiles;
create policy "Profile owner reads own profile" on public.profiles for select to authenticated using (auth.uid()=id);
drop policy if exists "Profile owner inserts own profile" on public.profiles;
create policy "Profile owner inserts own profile" on public.profiles for insert to authenticated with check (auth.uid()=id);
drop policy if exists "Profile owner updates own profile" on public.profiles;
create policy "Profile owner updates own profile" on public.profiles for update to authenticated using (auth.uid()=id) with check (auth.uid()=id);

drop policy if exists "User reads own ledger" on public.wallet_ledger;
create policy "User reads own ledger" on public.wallet_ledger for select to authenticated using (auth.uid()=user_id);
-- Intentionally no INSERT/UPDATE/DELETE policies for wallet_ledger.
-- Only trusted server-side payment/transfer webhook logic should write ledger entries.

drop policy if exists "User reads own referrals" on public.referrals;
create policy "User reads own referrals" on public.referrals for select to authenticated using (auth.uid()=referrer_id);

-- Never expose the Supabase service_role key in frontend code.
