-- Finds uploaded images that no message points to any more (deleted chats, failed cleanups).
-- Only the scheduled cleanup-files Edge Function (service role) may call it.
create function public.orphaned_chat_files(p_min_age interval default interval '1 day', p_limit integer default 500)
returns table (path text) language sql security definer set search_path = ''
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'chat-images'
    and o.created_at < now() - p_min_age
    and not exists (select 1 from public.messages m where m.attachment_path = o.name)
  order by o.created_at
  limit greatest(1, least(p_limit, 1000));
$$;

revoke all on function public.orphaned_chat_files(interval, integer) from public, anon, authenticated;
grant execute on function public.orphaned_chat_files(interval, integer) to service_role;
