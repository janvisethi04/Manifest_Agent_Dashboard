# Manifest Agent Dashboard

Private admin workspace for the **Speech to Speech Agent** and **STT-TTS Agent**. Each agent sends sessions, questionnaire answers, transcript messages, and Miro board status to a single PostgreSQL database. Sessions are scoped to the agent and associated with a participant by normalized email.

## Run and deploy

1. Create or select a Supabase project. In the Supabase SQL editor, run every migration under `supabase/migrations` in filename order.
2. Create a confirmed email/password admin in Supabase Auth. Set the account's email as `DASHBOARD_ADMIN_EMAIL` in the dashboard's server environment. The dashboard sign-in screen only asks for the password. Disable self-signups if the Supabase project is dedicated to this app.
3. Copy `.env.example` to `.env.local` and populate the Supabase URL, publishable key, server-only service role or secret key and two distinct random ingest keys. A key can be generated with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
4. Run `npm ci`, then `npm run dev`. For production, deploy the Next.js app with the same environment variables and use its HTTPS origin in the agent configuration.
5. In [Manifest_Agent](https://github.com/janvisethi04/Manifest_Agent), configure `MANIFEST_DASHBOARD_URL` and set `MANIFEST_DASHBOARD_KEY` to the **Speech to Speech** ingest key. In [Manifest_2027](https://github.com/Janvi1804/Manifest_2027), use the same origin and the **STT-TTS** ingest key. Redeploy the two agents with their dashboard integrations.
6. Configure an existing `MIRO_ACCESS_TOKEN` on each agent, with board read/write access on a team that permits public viewer links. Run a new session in each agent, check that the questionnaire and transcript appear in the correct tab, and open each public board from a signed-out browser.

Only the dashboard process receives the database service role key. Agents use server-side ingest keys. The database tables and ingestion function restrict direct client access. End users identify their sessions by the email entered during onboarding. The dashboard supports new captures after rollout.

## Ingestion

`POST /api/ingest` expects a bearer key and the `X-Manifest-Agent` header (`speech-to-speech` or `stt-tts`). All events include a UUID `sessionId` and a `type`.

| Type | Fields |
| --- | --- |
| `start` | `email`, `answers` |
| `messages` | `messages` array of `{ id, speaker, text }` |
| `status` | `status` set to `active`, `interrupted`, or `completed` |
| `board` | `status` set to `public`, `blocked`, or `failed`. Public status requires `boardId` and `url`. |

Retries reuse message IDs. The database ignores duplicates within a session and rejects updates that supply a different email for an existing session. Agents retry transient delivery failures and log event type and HTTP status for failed deliveries. Use the agent logs to diagnose missing captures during rollout.
