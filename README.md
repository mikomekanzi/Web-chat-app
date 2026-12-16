# Messaging app

A React, TypeScript, Vite, Tailwind and Supabase messaging application in development. It supports email/password accounts, password recovery, editable profiles, private and group conversations, paginated history, text, image attachments, archiving, opt-in online status, and browser notifications. It is **not yet production-ready**; see the limitations below.

Outgoing messages show a clock while sending, one check when saved, and two checks when another member has viewed messages up to that point. In a group, two checks mean at least one other member, not necessarily everyone. A failed or unconfirmed send keeps the draft and shows an error; check the conversation before retrying.

Press and hold another person's message, or use its reaction button, to choose an emoji. Choose your reaction again to remove it. Reactions require the message reactions database migration.

Tap a private chat's header or a group member's name to see their display name, username, bio and available online status. When starting a conversation or adding a group member, usernames work with or without a leading `@`.

In profile settings, turn on “Show my online status” to share your status and see the status of others who opted in. Status is approximate: it expires after 90 seconds without an update and may be delayed by a suspended app or network. Read receipts are separate.

## Run locally

1. Install Node.js 22.12 or newer and run `npm install`.
2. Create a Supabase project. For a fresh project, run the SQL files in `supabase/migrations` in filename order, **once each**, in its SQL Editor. Do not rerun migrations already applied.
3. Copy `.env.example` to `.env.local` and fill in the project URL and publishable key (or legacy anon key). Never use a secret or service-role key in the browser.
4. In Supabase Authentication → URL Configuration, set the Site URL to `http://127.0.0.1:4173` for local testing. In Realtime Settings, disable **Allow public access to channels** to enforce private-channel authorization.
5. Run `npm run dev -- --host 127.0.0.1 --port 4173 --strictPort` and open `http://127.0.0.1:4173`. Restart Vite after changing environment variables.
6. Create an account and confirm your email if requested. Use profile settings to choose a display name and username; share the username with someone to start a chat.

The Supabase default email service has delivery and rate limits. Configure a suitable SMTP service before inviting real users.

## Commands

- `npm run dev` starts the development server.
- `npm test` runs the focused message-history tests.
- `npm run typecheck` checks TypeScript.
- `npm run build` checks TypeScript and creates the production site in `dist`.
- `npm run preview` serves the production build locally.

## Security and privacy

Supabase authenticates users; database row-level security restricts conversations, membership, and messages to members. Online status is opt-in and its database RPCs restrict it to members of shared conversations who both opted in. The image bucket is private and files are served using temporary signed URLs. Signed URLs remain usable until they expire even if a member leaves. Usernames, display names, and bios can be read by other signed-in users to allow discovery.

**Messages are not end-to-end encrypted.** Supabase and its operators can access stored content. The access policies and application require further multi-user security and integration testing before sensitive or production use. Never put secret or service-role keys in `VITE_` variables: Vite includes those values in the browser bundle.

## Current limitations

- Push notifications when the app is closed, account deletion and a daily cleanup of unreferenced images exist but need the Edge Functions deployed in your own Supabase project (see DEVELOPMENT.md).
- Read indicators represent messages visible in an open, foreground chat, not proof that someone actually read them. Existing messages have no recorded read status until viewed again.
- Group admins can add members; the earliest remaining member becomes admin when the current admin leaves. Groups are limited to 50 members.
- Attachments are images only (JPEG, PNG, GIF or WebP, up to 10 MB). Signed image links expire after one hour and are renewed while the conversation is open.
- Online status privacy, password recovery, group, attachment, and longer history flows need end-to-end verification.

## Vercel preparation

When importing the repository, set its **Root Directory** to `Web Application`. Use the Vite defaults (`npm run build`, output directory `dist`) and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel. In Supabase Authentication → URL Configuration, update the Site URL to the deployed URL and add any permitted local or preview redirect URLs. `vercel.json` provides the client-side route fallback. `.vercelignore` restricts CLI uploads to application files; update it if the app gains additional assets. The current CLI-created deployment is not linked to Git and will not automatically redeploy on changes.

See [DEVELOPMENT.md](DEVELOPMENT.md) for the architecture and remaining work.
