# Gemini API smoke test (strict $0 setup)

This repository includes a Node.js smoke test and a Gemini-backed academic assistant integration on the feature branch. The assistant keeps catalogue search local and sends general academic questions to Gemini through the Node.js server. It does not store chat messages or change the production database.

## 1. Create a Gemini API key

1. Open https://aistudio.google.com/app/apikey.
2. Select or create a Google AI Studio project.
3. Create an API key for the Gemini API.
4. Open the AI Studio Rate Limits page and verify that the chosen model has a non-zero free-tier quota for this project.
5. Do not attach billing or add prepaid credits. If the project says **Free tier unavailable** or **Restricted**, stop: the strict-$0 requirement cannot be met with that project.

The free tier is subject to account/project eligibility, model availability and changing quotas. A key being created successfully does not prove that generation requests are allowed. Do not assume that a ChatGPT subscription includes Gemini API credits.

## 2. Run the one-request test locally (Windows PowerShell)

From the repository root:

```powershell
$env:GEMINI_API_KEY = "PASTE_YOUR_KEY_HERE"
$env:GEMINI_MODEL = "gemini-3.5-flash-lite"
npm run ai:test
Remove-Item Env:GEMINI_API_KEY
Remove-Item Env:GEMINI_MODEL
```

The selected project was tested successfully in AI Studio with `gemini-3.5-flash-lite`. Re-check the Rate Limits page before relying on free-tier access, because quotas and eligibility can change.

The script makes one small text-only request and prints the requested model, served model and token usage. It never prints the API key. It uses Node.js built-in `fetch`; no additional package is required.

## 3. Interpret the result

- **200 / Gemini API connection: OK**: generation works for the selected model at test time.
- **403 PERMISSION_DENIED**: the project may not be eligible for Gemini API free tier, or access is restricted. Do not enable billing under the zero-budget requirement.
- **429 RESOURCE_EXHAUSTED**: quota/rate limit reached or unavailable; inspect AI Studio Rate Limits and wait for reset.
- **404**: the model ID is unavailable or incorrect for this project.
- **5xx / timeout**: temporary provider or network issue; retry later, not repeatedly.

## 4. Add the key to Render only after the local test passes

In Render Dashboard → `PrepaUR48` → Environment:

- Add `GEMINI_API_KEY` with the secret key value.
- Add `GEMINI_MODEL` with the exact model ID that passed the test.
- Save the changes.

Never put the key in GitHub, frontend JavaScript, HTML, screenshots, or chat messages. Do not enable billing. The website's public traffic would all consume the same project quota, so a later public assistant must include server-side rate limits and usage caps.

## 5. How the student assistant works

- Existing local chatbot actions remain local: greetings, help, announcements, installation guidance, admin guidance, latest resources, and catalogue searches.
- When a student asks a general academic question that is not a specific resource lookup, the browser sends it to `POST /api/ai/chat`.
- The Node.js server reads `GEMINI_API_KEY` and `GEMINI_MODEL` from environment variables and calls Gemini. The key is never sent to the browser.
- The assistant supports French, Arabic and English, keeps only the last six conversation messages in browser memory, and does not persist conversations.
- The prompt tells Gemini not to invent official university information or claim that a file exists. The catalogue remains the source of truth for course, TD, TP, exam and correction links.
- The endpoint limits each message to 1,000 characters, limits history to six messages, applies an in-memory limit of eight AI requests per IP address per hour, and times out provider requests after 25 seconds.
- If Gemini is unavailable or the quota is reached, the chatbot shows a localized fallback message. Resource search continues to work without Gemini.

The integration is currently on `feature/gemini-api-test` and must be reviewed and tested before merging into `main`. Do not deploy it to production until the pull request is approved.

## 6. Zero-cost boundary

The Render service and the Gemini API must both remain on their free tiers. Gemini free-tier availability is not guaranteed for every account/project and quotas can change. A successful test is a point-in-time check, not a promise of unlimited production usage.

Official pages:
- https://ai.google.dev/gemini-api/docs
- https://ai.google.dev/gemini-api/docs/rate-limits
- https://ai.google.dev/gemini-api/docs/pricing
- https://aistudio.google.com/
