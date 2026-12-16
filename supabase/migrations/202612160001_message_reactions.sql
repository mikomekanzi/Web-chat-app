create table public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '😮', '😢')),
  primary key (message_id, user_id)
);

alter table public.message_reactions enable row level security;
revoke all on public.message_reactions from anon, authenticated;
grant select, insert, update, delete on public.message_reactions to authenticated;

create policy "Conversation members can see reactions"
on public.message_reactions for select to authenticated
using (exists (
  select 1 from public.messages m
  where m.id = message_id and public.is_conversation_member(m.conversation_id)
));

create policy "Members can react to other members' messages"
on public.message_reactions for insert to authenticated
with check (user_id = (select auth.uid()) and exists (
  select 1 from public.messages m
  where m.id = message_id and m.sender_id <> (select auth.uid())
    and public.is_conversation_member(m.conversation_id)
));

create policy "Members can change their own reactions"
on public.message_reactions for update to authenticated
using (user_id = (select auth.uid()) and exists (
  select 1 from public.messages m
  where m.id = message_id and m.sender_id <> (select auth.uid())
    and public.is_conversation_member(m.conversation_id)
))
with check (user_id = (select auth.uid()) and exists (
  select 1 from public.messages m
  where m.id = message_id and m.sender_id <> (select auth.uid())
    and public.is_conversation_member(m.conversation_id)
));

create policy "Members can remove their own reactions"
on public.message_reactions for delete to authenticated
using (user_id = (select auth.uid()) and exists (
  select 1 from public.messages m
  where m.id = message_id and public.is_conversation_member(m.conversation_id)
));

create policy "Members receive reaction updates"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension = 'broadcast'
  and exists (
    select 1 from public.conversation_members m
    where m.user_id = (select auth.uid())
      and (select realtime.topic()) = 'message-reactions-' || m.conversation_id::text
  )
);

create function public.broadcast_reaction_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare conversation uuid;
begin
  select m.conversation_id into conversation from public.messages m
  where m.id = case when tg_op = 'DELETE' then old.message_id else new.message_id end;
  if conversation is not null then
    begin
      perform realtime.send('{"changed":true}'::jsonb, 'reaction_changed',
        'message-reactions-' || conversation::text, true);
    exception when others then
      raise warning 'Could not broadcast reaction update: %', sqlerrm;
    end;
  end if;
  return null;
end;
$$;

revoke all on function public.broadcast_reaction_change() from public, anon, authenticated;
create trigger message_reactions_broadcast
after insert or update or delete on public.message_reactions
for each row execute function public.broadcast_reaction_change();
