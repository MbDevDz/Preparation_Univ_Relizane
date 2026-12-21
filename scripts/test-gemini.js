'use strict';

// Minimal, one-request Gemini API smoke test.
// The API key is read only from the process environment and is never printed.

const apiKey = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

if (!apiKey) {
  console.error('Missing GEMINI_API_KEY. Set it in your local environment first.');
  process.exit(1);
}

if (!/^[a-zA-Z0-9._-]{3,100}$/.test(model)) {
  console.error('Invalid GEMINI_MODEL value.');
  process.exit(1);
}

async function main() {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'Reply with exactly: GEMINI_OK' }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 24 }
      }),
      signal: controller.signal
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = payload?.error?.message || `HTTP ${response.status}`;
      console.error(`Gemini API test failed (${response.status}): ${message}`);
      if (response.status === 403) {
        console.error('Check AI Studio project eligibility and whether Gemini API Free Tier is available for this project. Do not enable billing if your budget must remain $0.');
      } else if (response.status === 429) {
        console.error('The model quota or rate limit was reached. Check the AI Studio Rate Limits page and retry after the quota resets.');
      } else if (response.status === 404) {
        console.error('The selected model ID may be unavailable to this project. Check the current model list in AI Studio.');
      }
      process.exitCode = 1;
      return;
    }

    const answer = (payload.candidates || [])
      .flatMap(candidate => candidate.content?.parts || [])
      .map(part => part.text || '')
      .join('')
      .trim();

    if (!answer) {
      console.error('Gemini responded, but no text candidate was returned.');
      process.exitCode = 1;
      return;
    }

    console.log('Gemini API connection: OK');
    console.log(`Requested model: ${model}`);
    console.log(`Served model: ${payload.modelVersion || 'not reported'}`);
    console.log(`Test response: ${answer}`);
    if (payload.usageMetadata) {
      console.log(`Token usage: prompt=${payload.usageMetadata.promptTokenCount ?? 'n/a'}, output=${payload.usageMetadata.candidatesTokenCount ?? 'n/a'}, total=${payload.usageMetadata.totalTokenCount ?? 'n/a'}`);
    }
  } catch (error) {
    console.error(error.name === 'AbortError'
      ? 'Gemini API request timed out after 45 seconds.'
      : `Gemini API network error: ${error.message}`);
    process.exitCode = 1;
  } finally {
    clearTimeout(timeout);
  }
}

main();
