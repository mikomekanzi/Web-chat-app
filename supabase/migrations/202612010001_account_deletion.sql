-- Account deletion helpers. Only the server-side delete-account Edge Function (service role) may call them.

-- Every file that must be removed from storage when this user's account is deleted:
-- their own uploads, plus all files in chats that will disappear with them.
create function public.account_deletion_files(p_user uuid)
returns table (path text) language sql security definer set search_path = ''
as $$
  select distinct m.attachment_path
  from public.messages m
  where m.attachment_path is not null
    and (
      m.sender_id = p_user
      or m.conversation_id in (
        select c.id from public.conversations c
        join public.conversation_members me on me.conversation_id = c.id and me.user_id = p_user
        where c.kind = 'private'
           or not exists (
             select 1 from public.conversation_members o
             where o.conversation_id = c.id and o.user_id <> p_user
           )
      )
    );
$$;

-- Removes the user's data in one transaction. The auth user is deleted afterwards by the Edge Function.
create function public.prepare_account_deletion(p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  -- Private chats and groups where this person is the only member disappear completely.
  delete from public.conversations c
  where c.id in (select conversation_id from public.conversation_members where user_id = p_user)
    and (
      c.kind = 'private'
      or not exists (
        select 1 from public.conversation_members o
        where o.conversation_id = c.id and o.user_id <> p_user
      )
    );

  -- In remaining groups, hand over admin rights and ownership to the longest-standing other member.
  update public.conversation_members m set role = 'admin'
  where (m.conversation_id, m.user_id) in (
    select distinct on (o.conversation_id) o.conversation_id, o.user_id
    from public.conversation_members o
    where o.user_id <> p_user
      and o.conversation_id in (
        select conversation_id from public.conversation_members where user_id = p_user and role = 'admin'
      )
    order by o.conversation_id, (o.role = 'admin') desc, o.joined_at, o.user_id
  );

  update public.conversations c set created_by = (
    select o.user_id from public.conversation_members o
    where o.conversation_id = c.id and o.user_id <> p_user
    order by (o.role = 'admin') desc, o.joined_at, o.user_id limit 1
  )
  where c.created_by = p_user;

  delete from public.messages where sender_id = p_user;
  delete from public.conversation_members where user_id = p_user;
  delete from public.profiles where id = p_user;
end;
$$;

revoke all on function public.account_deletion_files(uuid) from public, anon, authenticated;
revoke all on function public.prepare_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.account_deletion_files(uuid) to service_role;
grant execute on function public.prepare_account_deletion(uuid) to service_role;
