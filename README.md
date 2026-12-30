# Lingo — multilingual AI call receptionist

Lingo is an industry-neutral, Cloudflare-ready web application for incoming phone calls. This source contains the full dashboard, persistent database, authenticated API, and real Twilio/Sarvam media bridge. It is not a deployed service yet: you will supply your own Twilio and Sarvam credentials and test a real inbound call.

## Architecture

```
Phone caller → Twilio Voice number → POST /twilio/voice
                        ↓ (two-way 8 kHz μ-law stream)
               Cloudflare Worker → CallSession Durable Object
                        ↔ Sarvam Saaras v4 realtime STT
                        → Sarvam 105B Conversations (LLM)
                        → Sarvam Bulbul v3 streaming TTS
                        ↔ Twilio WebSocket → caller hears Lingo
                        ↓
               Cloudflare D1 (configuration, call history,
                 redacted transcripts and support requests)
                        ↑
             Authenticated HTML/CSS/JavaScript dashboard
```

English, Telugu, Hindi, Tamil, Kannada and Malayalam are configured by default. Spoken language is detected automatically; enabled languages determine permitted replies. The opener is editable: **“Hey, {username}! I’m Lingo, your AI call receptionist. How can I help you today?”** For an incoming caller whose name is not known, the first greeting uses “user”. Lingo asks for the name and may use it after the caller supplies it. Set the greeting in the selected language. Support requests and caller-provided name are stored in D1; the number is masked, raw audio is not stored by this app, and callers are notified before streaming. The call transcript is redacted on a best-effort basis. The workflow does not claim to transfer calls or perform business actions that have not been configured.

## 1. Prerequisites (Windows, macOS or Linux)

- Node.js 22+ (Node 24 recommended), npm and a terminal.
- Cloudflare account, a Twilio account with a voice-enabled number, and Sarvam AI account with an API key.
- Internet is needed for package installation, deployment and the live cloud APIs. The **in-person** hackathon may use APIs, but real phone service cannot operate with zero connectivity.
- Trial credits/limits and phone-number availability depend on your accounts; Twilio trial calls may be limited to verified caller numbers. Check costs, account region, and local regulatory requirements before provisioning a number or enabling live.
- Do not paste API keys in HTML, JavaScript, this ZIP, a public GitHub repo or chat.

## 2. Run the dashboard locally

Extract the ZIP and open the extracted `Lingo` folder in VS Code. In terminal:

```sh
npm install
npm test
```

Copy the example environment file:

PowerShell:
```powershell
Copy-Item .dev.vars.example .dev.vars
```

macOS/Linux:
```sh
cp .dev.vars.example .dev.vars
```

Open `.dev.vars` locally. Replace `ADMIN_PASSWORD` with a strong unique password (at least 12 characters). Generate a random `SESSION_SECRET` (32+ characters) using:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Copy that result into SESSION_SECRET. For local dashboard testing, leave the other provider keys blank. The source starts in `APP_MODE=demo`; no live calling, AI billing or third-party calls are made in demo mode.

```sh
npm run db:local
npm run dev
```

Open the HTTP localhost address printed by Wrangler (usually http://localhost:8787), then sign in with your dashboard password. AI Studio lets you edit the prompt, language list, greeting, voice and business FAQs. Integrations → Local test console creates a labeled demo call. Check Call history and Support inbox, inspect the transcript, mark the test request resolved, and delete it if desired. Demo is only a functional local test, not a real telephone call.

## 3. Create the production Cloudflare database

```sh
npx wrangler login
npx wrangler d1 create lingo-db
```

Copy the returned database UUID into the D1 binding's `database_id` in `wrangler.jsonc` (replace the all-zero placeholder). The binding name must remain DB. The configuration declares the CallSession Durable Object binding and SQLite class migration; Wrangler creates it during deployment.

```sh
npm run db:remote
npm run deploy
```

The first deployment starts in demo mode. Copy the HTTPS Workers URL printed by Wrangler. If you're using your Hostinger domain through Cloudflare, attach your own custom domain in **Workers & Pages → Lingo worker → Settings → Domains & Routes**, then use that HTTPS origin instead. Don't alter DNS records that are unrelated to Lingo.

## 4. Add your actual secrets

Run each command separately in the Lingo directory. Wrangler prompts for the value without placing it in frontend files. Use a new strong production dashboard password and a random session secret. Use the Twilio account SID and primary Auth Token for standard webhook signature verification.

```sh
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
npx wrangler secret put SARVAM_API_KEY
npx wrangler secret put TWILIO_ACCOUNT_SID
npx wrangler secret put TWILIO_AUTH_TOKEN
npx wrangler secret put PUBLIC_BASE_URL
```

PUBLIC_BASE_URL should be precisely your public HTTPS origin, such as `https://lingo-receptionist.your-subdomain.workers.dev`, without path or query. Obtain the Sarvam key from your [Sarvam developer console](https://dashboard.sarvam.ai/); see [authentication docs](https://docs.sarvam.ai/api-reference/authentication). Obtain SID/token from [Twilio Console](https://console.twilio.com/). Use the correct project/account for the phone number.

Set `APP_MODE` to `live` in `wrangler.jsonc` and deploy again:

```sh
npm run deploy
```

Sign in to the production site. Integrations should report credential presence, **not verified API health**; a real call is required to verify credentials and connectivity. Do not expose these secrets to browser JavaScript. You may additionally protect dashboard routes with Cloudflare Access; do not protect the Twilio webhook/stream routes with an interactive login.

## 5. Connect the Twilio number

In Twilio Console → Phone Numbers → Manage → Active numbers → select your **voice-enabled** Twilio number.

In Voice Configuration:

- A call comes in: Webhook
- URL: `<PUBLIC_BASE_URL>/twilio/voice`
- HTTP method: POST
- Call status callback (optional if console supports it): `<PUBLIC_BASE_URL>/twilio/status`, POST

Save. Lingo validates X-Twilio-Signature against your exact public URL and Auth Token; its WebSocket also verifies an expiring per-call token and account/call IDs before activating a call. Never disable verification to bypass an error. If a reverse proxy, alternate host or path is used, update PUBLIC_BASE_URL and the Twilio webhook to match exactly. Do not add query strings to the stream URL. The stream carries the token as a custom parameter.

## 6. Actual call acceptance test (required before launch)

1. From a verified phone number, call your Twilio number. Listen for the AI/transcription notice and Lingo greeting.
2. Say a name and a support request in English. Confirm transcript and support appear in Call history and Support inbox. The dashboard refreshes final turns every 2.5 seconds.
3. Repeat in Telugu, Hindi, Tamil, Kannada and Malayalam. Verify the response language, recognition and voice for each (TTS quality may vary). Check a language switch mid-call.
4. Interrupt Lingo while it speaks; ensure Twilio clears buffered audio and the latest turn is answered.
5. Say "stop" or explicitly decline transcription. Ensure Lingo ends the call and does not retain message text/identifying details for that session.
6. Try an invalid call webhook signature, wrong token, expired session, unauthorized dashboard access and denied credentials; they must fail closed.
7. Test provider failures, disconnects, phone hangup, D1 persistence, duplicate events, and more than one concurrent call.
8. Mark a support request resolved, reopen it, and delete a completed test call.

The project has a 15 minute live call cutoff and 30 day default retention; adjust `RETENTION_DAYS` (1–90) if appropriate. Provider usage and retention are separate from Lingo’s storage and must be reviewed in their dashboards. Review applicable privacy, recording/transcription consent, terms, rate limits and production use before real customers call. Lingo currently stores support information rather than actually dispatching messages, booking, taking payments or transferring to a human. A team member can act on the support inbox. Add explicit approved integrations later.

## Files and tests

- `public/index.html`, `style.css`, `app.js` — responsive UI, prompt workspace and call inbox.
- `src/worker.js` — authenticated REST API, signed Twilio webhooks, WebSocket Durable Object and speech/LLM/TTS pipeline.
- `src/core.js` — language, signature, greeting, prompt and redaction helpers.
- `migrations/0001_init.sql` — D1 schema, messages cascade and support request states.
- `test/project.test.js` — unit and in-memory SQLite integration tests, Twilio signature and API mock pipeline.
- `wrangler.jsonc` — Worker, static assets, D1, Durable Object and scheduled retention.
- `.dev.vars.example` — nonsecret configuration template.

No real credentials are provided. Tests use local/mocked provider responses; they are not equivalent to a live telephone test with your subscription and number.

### Official references

- [Cloudflare Worker static assets](https://developers.cloudflare.com/workers/static-assets/get-started/)
- [D1 database setup](https://developers.cloudflare.com/d1/get-started/)
- [Durable Object WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)
- [Twilio inbound voice and webhook setup](https://www.twilio.com/docs/voice/tutorials/how-to-respond-to-incoming-phone-calls)
- [Twilio media message format](https://www.twilio.com/docs/voice/media-streams/websocket-messages)
- [Sarvam realtime transcription](https://docs.sarvam.ai/api-reference/speech-to-text/transcribe/realtime/ws)
- [Sarvam chat completions](https://docs.sarvam.ai/api-reference/chat/chat-completions-v2)
- [Sarvam TTS streaming](https://docs.sarvam.ai/api-reference/text-to-speech/convert-stream)
