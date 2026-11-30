-- Apply this migration to a new Supabase project before using the app.
create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,30}$'),
  display_name text not null check (char_length(display_name) between 1 and 80),
  bio text not null default '' check (char_length(bio) <= 240),
  created_at timestamptz not null default now()
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('private', 'group')),
  name text check (name is null or char_length(name) between 1 and 80),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  check ((kind = 'private' and name is null) or (kind = 'group' and name is not null))
);

create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  archived boolean not null default false,
  primary key (conversation_id, user_id)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id),
  body text not null default '' check (char_length(body) <= 4000),
  attachment_path text,
  created_at timestamptz not null default now(),
  check (length(trim(body)) > 0 or attachment_path is not null),
  check (attachment_path is null or attachment_path like conversation_id::text || '/' || sender_id::text || '/%')
);

create index messages_conversation_created on public.messages (conversation_id, created_at desc);
create index members_user on public.conversation_members (user_id);

create function public.create_profile_for_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, username, display_name)
  values (new.id, 'user_' || replace(new.id::text, '-', ''), 'New member');
  return new;
end;
$$;

-- UUID-derived usernames need room for the prefix.
alter table public.profiles drop constraint profiles_username_check;
alter table public.profiles add constraint profiles_username_check
  check (username ~ '^[a-z0-9_]{3,40}$');

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.create_profile_for_user();

create function public.is_conversation_member(p_conversation uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.conversation_members
    where conversation_id = p_conversation and user_id = auth.uid()
  );
$$;

create function public.create_conversation(p_members uuid[], p_name text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  other_ids uuid[];
  result uuid;
begin
  if caller is null then raise exception 'Sign in required'; end if;
  select coalesce(array_agg(distinct id), '{}'::uuid[]) into other_ids
  from unnest(coalesce(p_members, '{}'::uuid[])) as id
  where id is not null and id <> caller;
  if cardinality(other_ids) < 1 or cardinality(other_ids) > 49 then
    raise exception 'Select between 1 and 49 other members';
  end if;
  if (select count(*) from public.profiles where id = any(other_ids)) <> cardinality(other_ids) then
    raise exception 'A selected member no longer exists';
  end if;
  if p_name is null then
    if cardinality(other_ids) <> 1 then raise exception 'Private conversations require one other member'; end if;
    perform pg_advisory_xact_lock(hashtextextended(
      least(caller::text, other_ids[1]::text) || greatest(caller::text, other_ids[1]::text), 0));
    select c.id into result from public.conversations c
    where c.kind = 'private'
      and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = caller)
      and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = other_ids[1])
      and (select count(*) from public.conversation_members m where m.conversation_id = c.id) = 2
    limit 1;
    if result is not null then
      update public.conversation_members set archived = false
      where conversation_id = result and user_id = caller;
      return result;
    end if;
  elsif length(trim(p_name)) not between 1 and 80 then
    raise exception 'Group name must be between 1 and 80 characters';
  end if;
  insert into public.conversations (kind, name, created_by)
  values (case when p_name is null then 'private' else 'group' end, trim(p_name), caller)
  returning id into result;
  insert into public.conversation_members (conversation_id, user_id, role)
  values (result, caller, 'admin');
  insert into public.conversation_members (conversation_id, user_id)
  select result, id from unnest(other_ids) as id;
  return result;
end;
$$;

create function public.add_group_member(p_conversation uuid, p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.conversation_members m join public.conversations c on c.id = m.conversation_id
    where m.conversation_id = p_conversation and m.user_id = auth.uid()
      and m.role = 'admin' and c.kind = 'group'
  ) then raise exception 'Only group admins can add members'; end if;
  if (select count(*) from public.conversation_members where conversation_id = p_conversation) >= 50 then
    raise exception 'This group has reached its member limit';
  end if;
  insert into public.conversation_members (conversation_id, user_id)
  values (p_conversation, p_user) on conflict do nothing;
end;
$$;

create function public.update_conversation_state(p_conversation uuid, p_archived boolean default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.conversation_members
  set last_read_at = now(), archived = coalesce(p_archived, archived)
  where conversation_id = p_conversation and user_id = auth.uid();
  if not found then raise exception 'Conversation not found'; end if;
end;
$$;

create function public.leave_group(p_conversation uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare current_role text;
begin
  select m.role into current_role
  from public.conversation_members m join public.conversations c on c.id = m.conversation_id
  where m.conversation_id = p_conversation and m.user_id = auth.uid() and c.kind = 'group';
  if current_role is null then raise exception 'Group not found'; end if;
  if current_role = 'admin' and exists (
    select 1 from public.conversation_members where conversation_id = p_conversation and user_id <> auth.uid()
  ) then
    update public.conversation_members set role = 'admin'
    where (conversation_id, user_id) = (
      select conversation_id, user_id from public.conversation_members
      where conversation_id = p_conversation and user_id <> auth.uid()
      order by joined_at, user_id limit 1
    );
  end if;
  delete from public.conversation_members where conversation_id = p_conversation and user_id = auth.uid();
  if not exists (select 1 from public.conversation_members where conversation_id = p_conversation) then
    delete from public.conversations where id = p_conversation;
  end if;
end;
$$;

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;

create policy "Profiles are visible to signed-in users" on public.profiles for select to authenticated using (true);
create policy "Users update their own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy "Members see conversations" on public.conversations for select to authenticated
  using (public.is_conversation_member(id));
create policy "Members see other members" on public.conversation_members for select to authenticated
  using (public.is_conversation_member(conversation_id));
create policy "Members see messages" on public.messages for select to authenticated
  using (public.is_conversation_member(conversation_id));
create policy "Members send messages" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_conversation_member(conversation_id));
create policy "Authors delete messages" on public.messages for delete to authenticated
  using (sender_id = auth.uid() and public.is_conversation_member(conversation_id));

revoke all on public.profiles, public.conversations, public.conversation_members, public.messages from anon, authenticated;
grant select on public.profiles, public.conversations, public.conversation_members, public.messages to authenticated;
grant update (username, display_name, bio) on public.profiles to authenticated;
grant insert (conversation_id, sender_id, body, attachment_path), delete on public.messages to authenticated;
revoke all on function public.create_profile_for_user() from public;
revoke all on function public.is_conversation_member(uuid) from public;
revoke all on function public.create_conversation(uuid[], text) from public;
revoke all on function public.add_group_member(uuid, uuid) from public;
revoke all on function public.update_conversation_state(uuid, boolean) from public;
revoke all on function public.leave_group(uuid) from public;
grant execute on function public.is_conversation_member(uuid) to authenticated;
grant execute on function public.create_conversation(uuid[], text) to authenticated;
grant execute on function public.add_group_member(uuid, uuid) to authenticated;
grant execute on function public.update_conversation_state(uuid, boolean) to authenticated;
grant execute on function public.leave_group(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-images', 'chat-images', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

create policy "Members upload their own images" on storage.objects for insert to authenticated
with check (
  bucket_id = 'chat-images'
  and (storage.foldername(name))[2] = auth.uid()::text
  and exists (select 1 from public.conversation_members m
    where m.conversation_id::text = (storage.foldername(name))[1] and m.user_id = auth.uid())
);
create policy "Members view attached images" on storage.objects for select to authenticated
using (
  bucket_id = 'chat-images' and (
    exists (
      select 1 from public.messages m where m.attachment_path = name
        and public.is_conversation_member(m.conversation_id)
    )
    or (
      (storage.foldername(name))[2] = auth.uid()::text
      and exists (select 1 from public.conversation_members m
        where m.conversation_id::text = (storage.foldername(name))[1] and m.user_id = auth.uid())
    )
  )
);
create policy "Members remove their own images" on storage.objects for delete to authenticated
using (
  bucket_id = 'chat-images'
  and (storage.foldername(name))[2] = auth.uid()::text
  and exists (select 1 from public.conversation_members m
    where m.conversation_id::text = (storage.foldername(name))[1] and m.user_id = auth.uid())
);

do $$
declare table_name text;
begin
  foreach table_name in array array['messages', 'conversations', 'conversation_members'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end;
$$;
