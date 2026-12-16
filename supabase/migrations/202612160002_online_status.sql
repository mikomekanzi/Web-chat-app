-- Online status is opt-in. The underlying tables are accessible only to these RPCs.
create table public.online_status_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  share_online boolean not null default false
);
create table public.online_status_activity (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_active_at timestamptz not null default now()
);
alter table public.online_status_settings enable row level security;
alter table public.online_status_activity enable row level security;
revoke all on public.online_status_settings, public.online_status_activity from public, anon, authenticated;

create function public.set_online_status_sharing(p_enabled boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare caller uuid := auth.uid();
begin
  if caller is null then raise exception 'Sign in required'; end if;
  if p_enabled is null then raise exception 'A privacy setting is required'; end if;
  insert into public.online_status_settings (user_id, share_online)
  values (caller, p_enabled)
  on conflict (user_id) do update set share_online = excluded.share_online;
  if not p_enabled then
    delete from public.online_status_activity where user_id = caller;
  end if;
end;
$$;

-- Lock the setting while recording activity so an opt-out cannot race with a heartbeat.
create function public.refresh_online_status()
returns boolean language plpgsql security definer set search_path = ''
as $$
declare enabled boolean;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select s.share_online into enabled from public.online_status_settings s
  where s.user_id = auth.uid() for update;
  if enabled is distinct from true then return false; end if;
  insert into public.online_status_activity (user_id, last_active_at)
  values (auth.uid(), now())
  on conflict (user_id) do update set last_active_at = excluded.last_active_at;
  return true;
end;
$$;

create function public.get_contacts_online_status()
returns table (user_id uuid, online boolean)
language sql stable security definer set search_path = ''
as $$
  select other.user_id, coalesce(activity.last_active_at > now() - interval '90 seconds', false)
  from (
    select distinct theirs.user_id
    from public.conversation_members mine
    join public.conversation_members theirs on theirs.conversation_id = mine.conversation_id
    where mine.user_id = auth.uid() and theirs.user_id <> auth.uid()
  ) other
  join public.online_status_settings target on target.user_id = other.user_id and target.share_online
  left join public.online_status_activity activity on activity.user_id = other.user_id
  where exists (
    select 1 from public.online_status_settings viewer
    where viewer.user_id = auth.uid() and viewer.share_online
  )
  order by other.user_id;
$$;

revoke all on function public.set_online_status_sharing(boolean) from public, anon;
revoke all on function public.refresh_online_status() from public, anon;
revoke all on function public.get_contacts_online_status() from public, anon;
grant execute on function public.set_online_status_sharing(boolean) to authenticated;
grant execute on function public.refresh_online_status() to authenticated;
grant execute on function public.get_contacts_online_status() to authenticated;

-- Old conversation-viewer presence would disclose activity regardless of this setting.
drop policy if exists "Members receive conversation presence" on realtime.messages;
drop policy if exists "Members publish conversation presence" on realtime.messages;
