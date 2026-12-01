create or replace function public.record_pin_failure(p_user_id uuid)
returns table(pin_attempts integer, pin_locked_until timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_security(user_id, pin_attempts)
  values (p_user_id, 0)
  on conflict (user_id) do nothing;

  return query
  update public.user_security s
  set
    pin_attempts = s.pin_attempts + 1,
    pin_locked_until = case
      when s.pin_attempts + 1 >= 4
        then now() + interval '15 minutes'
      else s.pin_locked_until
    end
  where s.user_id = p_user_id
  returning s.pin_attempts, s.pin_locked_until;
end;
$$;

create or replace function public.clear_pin_failures(p_user_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.user_security
  set pin_attempts = 0,
      pin_locked_until = null
  where user_id = p_user_id;
$$;

revoke all on function public.record_pin_failure(uuid) from public, anon, authenticated;
revoke all on function public.clear_pin_failures(uuid) from public, anon, authenticated;

grant execute on function public.record_pin_failure(uuid) to service_role;
grant execute on function public.clear_pin_failures(uuid) to service_role;
