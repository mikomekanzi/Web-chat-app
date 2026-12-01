-- The send-push Edge Function reads these tables with the service role, which had no table privileges.
grant select on public.messages, public.profiles, public.conversations, public.conversation_members to service_role;
grant select, delete on public.push_subscriptions to service_role;
