alter table public.conversation_members
  add column last_seen_message_at timestamptz,
  add column last_seen_message_id uuid;

create function public.mark_message_seen(p_conversation uuid, p_message uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  seen_at timestamptz;
begin
  if auth.uid() is null or not public.is_conversation_member(p_conversation) then
    raise exception 'Conversation not found';
  end if;

  select created_at into seen_at
  from public.messages
  where id = p_message and conversation_id = p_conversation and sender_id <> auth.uid();
  if not found then raise exception 'Message not found'; end if;

  update public.conversation_members
  set last_seen_message_at = seen_at, last_seen_message_id = p_message
  where conversation_id = p_conversation and user_id = auth.uid()
    and (last_seen_message_at is null or
      (last_seen_message_at, last_seen_message_id) < (seen_at, p_message));
end;
$$;

revoke all on function public.mark_message_seen(uuid, uuid) from public;
grant execute on function public.mark_message_seen(uuid, uuid) to authenticated;
