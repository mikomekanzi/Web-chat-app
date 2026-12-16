# Development guide

## Structure

```text
src/
  app/             Authentication state and application routing
  lib/             Supabase client and configuration
  pages/           Setup, authentication, and messaging UI
  styles/          Global styles and Tailwind
  main.tsx         React entry point
supabase/migrations/
  202611300001_messaging.sql         Schema, access policies, storage, and Realtime publication
  202611300002_private_presence.sql  Private Realtime channel policies
  202611300003_message_receipts.sql  Message read positions
  202612010001_account_deletion.sql  Helpers used by the delete-account Edge Function
  202612010002_orphaned_files.sql  Finds unreferenced images for the daily cleanup-files function (Supabase Cron + CLEANUP_SECRET function secret)
  202612010003_push_notifications.sql  Push subscriptions table, save/remove functions and a trigger that calls send-push on each new message
  202612010004_push_service_role_grants.sql  Push function table privileges
  202612160001_message_reactions.sql  Reaction storage, access policies, and private live updates
  202612160002_online_status.sql  Opt-in activity and privacy-enforced online status RPCs
```

`.env.local` is ignored by Git. Vite embeds `VITE_` values into the browser bundle; only the Supabase project URL and publishable/anon key belong there.

## Architecture

The browser talks directly to Supabase Auth, Postgres, Storage and Realtime. Conversations and members are created through database functions that check the caller. Row-level security protects reads and writes; clients cannot directly add group members or change their roles. Images are stored in a private bucket with conversation- and uploader-scoped policies. The client subscribes to database changes, and browser notifications require permission.

The SQL files are one-time migrations for a new project and should be applied in order. Do not rerun an applied migration. Disable public Realtime channels in the Supabase dashboard to enforce private-channel authorization. Future schema changes should be added as separate, reviewed migrations rather than editing an applied migration.

Reactions require `202612160001_message_reactions.sql` applied before deploying the client.
Members can select one of five reactions per other person's message; selecting it again removes it.
Private conversation-scoped broadcasts prompt clients to reload reaction counts.

Online status defaults to off. The app records a heartbeat every 30 seconds while
visible; a heartbeat expires after 90 seconds. Private RPCs return only opted-in
members of shared conversations, and only to a caller who has also opted in.
Disabling sharing removes the stored heartbeat. Browser suspension or network
interruptions can delay changes. Read receipts are independent of this setting.
The migration removes the older conversation-viewing presence policies, which
did not honor online-status privacy; older clients must be refreshed.

## Remaining work

## Push notifications (Web Push)

Flow: a new row in `messages` fires a trigger, which posts the message id to the `send-push` Edge Function (via `pg_net`). The function looks up the other members' saved browser subscriptions and sends an encrypted push through the browser vendor's push service. `public/sw.js` (the service worker) shows it even when the site is closed.

Setup in your own Supabase project:
1. Generate a VAPID key pair (for example `npx web-push generate-vapid-keys`). The public key goes in `VITE_VAPID_PUBLIC_KEY`; the private key is never committed.
2. Apply `202612010003_push_notifications.sql`.
3. Deploy `supabase/functions/send-push` with "Verify JWT" off, and add the function secrets `PUSH_SECRET` (random, 24+ characters), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` address or your site URL).
4. Create two Vault secrets: `push_function_url` (the function URL) and `push_secret` (same value as `PUSH_SECRET`), e.g. `select vault.create_secret('...', 'push_secret');`.

Without `VITE_VAPID_PUBLIC_KEY` the app falls back to in-page alerts only. iPhones only deliver web push after the site is added to the Home Screen.

Before production, add the remaining items. Account deletion (`supabase/functions/delete-account`) and daily orphaned-image cleanup (`supabase/functions/cleanup-files`) are Edge Functions deployed manually in Supabase; deploy them and create the `CLEANUP_SECRET` function secret and cron job in your own project. Add automated multi-user integration tests for RLS, group membership, history and storage, and test password recovery, reconnects and notification behavior. Review access controls and conduct a security assessment. Configure production email delivery and auth redirect URLs, then deploy and verify the actual Vercel environment.
