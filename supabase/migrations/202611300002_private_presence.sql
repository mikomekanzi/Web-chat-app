-- Channel authorization is checked when Realtime joins a private channel.
create policy "Users receive their own change channel"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension = 'broadcast'
  and (select realtime.topic()) = 'messages-' || (select auth.uid())::text
);

create policy "Members receive conversation presence"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension = 'presence'
  and exists (
    select 1 from public.conversation_members m
    where m.user_id = (select auth.uid())
      and 'conversation-presence-' || m.conversation_id::text = (select realtime.topic())
  )
);

create policy "Members publish conversation presence"
on realtime.messages for insert to authenticated
with check (
  realtime.messages.extension = 'presence'
  and exists (
    select 1 from public.conversation_members m
    where m.user_id = (select auth.uid())
      and 'conversation-presence-' || m.conversation_id::text = (select realtime.topic())
  )
);
