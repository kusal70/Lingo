# Lingo — reusable private demo URL + Google Sheets update

This combined patch includes the latest phone audio, spoken language selection, Google Sheets request extraction, and stable private demo URL. It supersedes the immediately previous Google Sheets patch. If you installed that patch already, merge this one normally; Wrangler skips previously applied migrations. Your original deployed `wrangler.jsonc` (real database ID and live mode) and secrets are not included or replaced.

## Install in your existing Lingo VS Code project
1. Extract this ZIP; copy the folders `src`, `public`, `test`, `migrations`, `google-sheets` into your existing Lingo project folder (the one containing `package.json`). Replace matching files. Keep your own wrangler configuration.
2. Run `npm test` (19 tests), then `npm run db:remote` (confirm initial migrations if prompted). This adds private link/session and export state tables.
3. For Google Sheets automatic retry, follow the included `GOOGLE-SHEETS-SETUP.md` cron edit. If you already connected Sheets, no need to redo the connection. If Google Sheets is not configured, phone calls continue working normally and no export is sent.
4. Run `npm run deploy`. Refresh your deployed dashboard with Ctrl+F5.

## Configure Twilio once
1. In Lingo → Integrations → **Reusable private demo link**, click **Enable & copy stable link**. It copies a private URL to your clipboard. Stop `wrangler tail` first, if it is running. Do not share the URL, raw request logs, or screenshots showing the token.
2. In Twilio → Try out Voice → Start a call → Custom → Webhook URL, replace the older temporary link with this one. Save it, use the registered verified mobile number, and leave the URL in place for subsequent calls. Use POST if method is selectable.
3. You can make future demo calls using that SAME URL. Each new call gets its own internally signed 15-minute session; there is no need to generate or paste a link every time. Only if you rotate or revoke/re-enable the demo link is a new URL necessary. The private demo link is enabled for 30 days at a time: if you need it again after that window, use **Renew & copy same link** in Lingo. Renewal keeps the URL unchanged. The 30-day access window is a security control, not an extension of Twilio's trial.
4. First do just one short phone test. Lingo asks for your name and preferred language verbally, then switches language and records the conversation. If Sheets is connected, the completed-call summary exports automatically. Test the Sheet connection independently without calls using the fictional row button as documented in the Sheets setup guide.

## What stays safe
- This is an optional private *demo* capability link, not a public inbound business phone number or a change to provider authentication. The ordinary `/twilio/voice` still requires genuine Twilio signatures. Your trial and Sarvam credit restrictions remain in force.
- The link key is server-generated and authenticated with your existing session secret, kept masked in the authenticated dashboard; each call has a distinct signed, expiring callback token scoped to its own call. Where the trial proxy supplies CallSid, repeated initial requests for the same CallSid are deduplicated; missing CallSid still gets a bounded new session.
- The demo link permits up to 12 new sessions per rolling 24 hours, across rotations, to reduce the risk of consuming your credits. It remains private; whoever possesses an active link could initiate bounded demo sessions. Revoke immediately if exposed. Rotate generates a different URL and invalidates the old one, including active demo callbacks; revoke disables future use. Do not publish the link. The old single-use 15-minute invitation remains available if you prefer it.
- Real Twilio trial minutes, verified-number restrictions, and the existing two spoken support turns are unchanged. Do not upgrade or buy anything unless you intend to. Production use requires the authorized normal signed webhook, not this demo URL.

## Verification
19 automated tests passed, including repeated calls using an identical link, unique language/session records, proper callback binding, expired/renewed access, unauthorized request rejection, daily quotas, rotation and revocation, Google Sheets request extraction and retry. Cloudflare deploy dry run passed. No real Twilio calls or Sarvam credits were used during tests. Actual deployment and phone/audio/Sheets delivery must be checked in your account.
