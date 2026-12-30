# Lingo — automatic call summaries to Google Sheets

This combined update works with the December 30 voice-only language patch and includes the reusable demo link. It is industry-neutral. It extracts requested actions, an English summary, requested dates/times as stated, source/origin, destination, company/provider, flexible field/value facts, missing information, and a suggested follow-up. It does not complete real bookings. Every completed phone call with a caller transcript and export disclosure gets its own row, with the original call ID, caller name (if known), language, end time, and channel. Trial phone calls are labeled. Browser and demo calls, pre-update calls and declined calls are not automatically exported. The trial retains its two-turn cap. If a trial caller disconnects unexpectedly without a completion callback, an incomplete call is not exported as completed.

## 1. Install the update
- Extract the ZIP. Merge its `src`, `public`, `test`, `migrations` and `google-sheets` folders into your existing Lingo project; replace matching files. Keep your `wrangler.jsonc`, actual D1 ID, existing secrets, and dependencies.
- In the existing Lingo VS Code terminal, run:

```powershell
npm test
npm run db:remote
```

19 tests should pass; confirm the migration when prompted. This adds call-export and reusable demo link/session tables, preserving prior call data.
- For quick automatic retries after network failures, edit only the cron list in your existing `wrangler.jsonc` to this (keep your daily retention cron):

```jsonc
"triggers": {"crons": ["0 3 * * *", "*/5 * * * *"]}
```

- Run `npm run deploy`. The rest of the app works even when Sheets is not configured; no new live provider calls happen until setup below.

## 2. Create your private Google Sheet
1. Open https://sheets.new in the Google account that should own the private call data. Name the spreadsheet `Lingo Call Requests`. Do not publish it or share it publicly.
2. Click **Extensions → Apps Script**. Replace the starter `Code.gs` with the entire contents of the included `google-sheets/Code.gs`. Save it.
3. In the function dropdown at the top, choose **setupLingoSheet**, click Run, and authorize access to your spreadsheet when Google asks. This creates a styled `Lingo Requests` tab with its headers and registers the spreadsheet ID. Keep the tab name and header row unchanged. No service-account key or paid Google API subscription is needed for this method (Google Apps Script quotas apply).
4. Create a private random secret in your VS Code terminal:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Privately copy the generated 64-character value. Do not send it to anyone or capture it in a screenshot.
5. In Apps Script, click **Project Settings** (gear), scroll to **Script Properties**, and add property `LINGO_SECRET` with that value. Do not remove the `LINGO_SHEET_ID` property created by the setup function.
6. Click **Deploy → New deployment → Web app**. Description: Lingo private export. Execute as: **Me**. Who has access: **Anyone** (if your account permits). Deploy and authorize. This makes the receiving endpoint reachable by Cloudflare, NOT the spreadsheet public. The script accepts writes only with a correct HMAC signature and fresh timestamp; it has no read endpoint. Keep your sheet restricted. If your Google account disallows public web-app execution, stop and use a service-account integration instead; do not publish your sheet or relax authorization.
7. Copy the resulting **Web app URL**, ending `/exec` from `script.google.com/macros/s/.../exec`.

## 3. Connect the existing Cloudflare Worker
Run these two commands, one at a time, in your Lingo VS Code terminal. Paste the corresponding private value only when prompted.

```powershell
npx wrangler secret put SHEETS_WEBHOOK_URL
npx wrangler secret put SHEETS_WEBHOOK_SECRET
```

First paste the Google Apps Script web-app URL. Then paste the same 64-character secret from Script Properties. No other credentials need changing. Save/refresh your dashboard with Ctrl+F5.

## 4. Verify without spending Twilio minutes or Sarvam credits
- In Lingo → Integrations → Google Sheets → **Send fictional test row**. This sends explicitly marked fictional example info directly to the private sheet; no speech or AI request is used.
- Confirm a row appeared in your Google Sheet, with channel `Connection test (fictional)`. Delete that example row when finished. A green configured indicator alone does not prove the connection; a successful test row does.
- Once the test works, you can make one brief call using your existing private trial link flow. After completion, the new row should appear automatically. The post-call extraction uses one additional short Sarvam AI request (uses credits), never additional Twilio minutes. Do not repeat a live call if extraction/upload fails; inspect the Call History detail and integration status first. The bounded retries reuse the stored extraction when the Google upload fails; repeated AI failures may consume provider credits. A trial invitation remains 15 minutes/one session.

## Privacy and reliability
- The caller hears a disclosure before export begins. The private Sheet contains structured request summaries, not raw transcripts; the extraction prompt avoids passwords, payment data, medical details, and unnecessary personal details. Review AI summaries against the transcript before acting. Missing values remain blank rather than fabricated. The operator owns and controls the private sheet.
- The Cloudflare Worker sends a timestamped HMAC-authenticated JSON request. Apps Script rejects tampered or stale signatures; lock-protected call ID deduplication avoids duplicate rows on retries. Text resembling spreadsheet formulas is escaped. There are at most four automatic attempts; failures remain visible in Lingo. Retry eligible pending uploads from Integrations or the five-minute cron; resolve configuration issues first. Retention/deleting a call in Lingo does not erase a row already exported into your Google Sheet. Delete spreadsheet rows directly when required.
- 19 automated tests and the Cloudflare dry run verify the code with mocked providers, including the actual completion webhook, six voice languages, extraction, private receiver authentication, duplicate prevention and retry. Live Google Apps Script deployment and actual row delivery require your own connection test.

Official references: [Apps Script web apps](https://developers.google.com/apps-script/guides/web), [Content Service](https://developers.google.com/apps-script/guides/content), [Cloudflare waitUntil](https://developers.cloudflare.com/workers/runtime-apis/context/).
