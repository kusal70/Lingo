# Lingo v1.0 verification
Date: 29 December 2026

PASS — Eight automated tests: six-language settings and greeting, Twilio signatures and signed session tokens, 8 kHz μ-law format and XML escaping, model response and privacy handling, admin auth/CSRF/cookies, persistent demo call/inbox/transcript/resolve/delete, signed inbound webhook, and mocked provider-contract conversation.
PASS — Cloudflare Wrangler 4.177.0 local D1 migration (8 SQL commands).
PASS — Wrangler deployment dry-run with static assets, D1 and CallSession Durable Object bindings. No remote deployment made.
PASS — Actual local Wrangler HTTP smoke test: dashboard HTML, unauthenticated /api/calls rejected, login succeeded, six language settings returned, Telugu demo call created and persisted, and the test record deleted afterward. The cloud sandbox needed a local-only Node network-interface shim; the project itself does not contain the shim.
PASS — JavaScript syntax checks.
PENDING — Live Twilio number and real Sarvam credentials, real telephone audio quality, speech recognition in all six languages, barge-in, end-to-end latency, concurrency and failure recovery. No real phone calls were placed. No provider account was changed or billed during testing.
PENDING — Browser-based visual verification and production security/privacy review. Do not publish real caller records until you have appropriate consent, provider configuration and access controls.
