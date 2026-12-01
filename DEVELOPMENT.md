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
```

`.env.local` is ignored by Git. Vite embeds `VITE_` values into the browser bundle; only the Supabase project URL and publishable/anon key belong there.

## Architecture

The browser talks directly to Supabase Auth, Postgres, Storage and Realtime. Conversations and members are created through database functions that check the caller. Row-level security protects reads and writes; clients cannot directly add group members or change their roles. Images are stored in a private bucket with conversation- and uploader-scoped policies. The client subscribes to database changes, and browser notifications require permission.

The SQL files are one-time migrations for a new project and should be applied in order. Do not rerun an applied migration. Disable public Realtime channels in the Supabase dashboard to enforce private-channel authorization. Future schema changes should be added as separate, reviewed migrations rather than editing an applied migration.

## Remaining work

Before production, add background push. Account deletion (`supabase/functions/delete-account`) and daily orphaned-image cleanup (`supabase/functions/cleanup-files`) are Edge Functions deployed manually in Supabase; deploy them and create the `CLEANUP_SECRET` function secret and cron job in your own project. Add automated multi-user integration tests for RLS, group membership, history and storage, and test password recovery, reconnects and notification behavior. Review access controls and conduct a security assessment. Configure production email delivery and auth redirect URLs, then deploy and verify the actual Vercel environment.
