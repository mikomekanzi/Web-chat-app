-- Web Push: stores each browser's push subscription and asks the send-push Edge Function
-- to notify the other members whenever a message is inserted.
-- After applying, create two Vault secrets (see DEVELOPMENT.md):
--   push_function_url  the URL of the send-push Edge Function
--   push_secret        the same value as the PUSH_SECRET Edge Function secret

create table public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user on public.push_subscriptions (user_id);

-- No policies: clients can only use the two functions below; the Edge Function uses the service role.
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

-- A browser belongs to whoever is signed in on it, so saving reassigns the endpoint.
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or char_length(p_endpoint) > 2000
     or coalesce(char_length(p_p256dh), 0) not between 1 and 200
     or coalesce(char_length(p_auth), 0) not between 1 and 100 then
    raise exception 'Invalid push subscription';
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;

create function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

revoke all on function public.save_push_subscription(text, text, text) from public, anon;
revoke all on function public.remove_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.remove_push_subscription(text) to authenticated;

-- Calls the Edge Function after each new message. Never blocks or fails the message itself.
create function public.notify_new_message() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  fn_url text;
  fn_secret text;
begin
  select decrypted_secret into fn_url from vault.decrypted_secrets where name = 'push_function_url';
  select decrypted_secret into fn_secret from vault.decrypted_secrets where name = 'push_secret';
  if fn_url is null or fn_secret is null then return new; end if;
  perform net.http_post(
    url := fn_url,
    body := jsonb_build_object('message_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', fn_secret)
  );
  return new;
exception when others then
  return new;
end;
$$;

revoke all on function public.notify_new_message() from public, anon, authenticated;

create trigger messages_push after insert on public.messages
for each row execute function public.notify_new_message();
