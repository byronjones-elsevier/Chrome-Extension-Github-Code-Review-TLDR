# Real-provider test checklist

For HANDOFF items H-4 and H-15. Run this on a computer where you may use a
personal Anthropic or OpenAI account. It needs about 30 minutes. Nothing here
needs the repository; the release zip is enough.

## Before you start

- Create a new API key for this test, with a low spend limit, and delete it when
  done. Never paste a key into an issue, a chat, a log, or a screenshot.
- The extension sends code to the provider, so use a pull request on a **public**
  repository (or a throwaway one with nothing private). Do not use work code on a
  personal account.
- Use the latest release: download `github-focused-diff-VERSION.zip` from the
  GitHub release page, check it against the `.sha256` file, unzip it, open
  `chrome://extensions`, turn on Developer mode, and choose "Load unpacked".

## A. Anthropic (H-4, then H-15)

1. Open the extension's settings and choose "Add provider". Kind: Anthropic. Base
   URL `https://api.anthropic.com`. Model: a current Claude model from
   Anthropic's model list. Paste the key. Save, and allow the permission prompt.
2. Choose "Test connection". Expected:
   `Connected in N ms. Structured output: the server accepts JSON schema mode (best).`
   - If it says "Could not reach api.anthropic.com" with a valid key, the likely
     cause is the missing `anthropic-dangerous-direct-browser-access` header.
     That is exactly what H-4 asks. Write down the full message and stop.
   - "rejected the API key": check the key.
   - "out of credit or over its spending limit": add credit or raise the limit at
     the provider (a new account with no billing set up gets this).
   - "is rate limiting requests": a real rate limit; wait a minute and retry.
3. Open a small public pull request and press **TL;DR**. Choose "Send once" in
   the consent prompt. Expected: every visible section gets an explanation and a
   category, "Explanations finished." appears, and the Activity log has no error.
4. Open the same pull request again. Expected: it finishes at once from the
   cache.
5. In settings turn on "Rank sections by review priority", set the explanation
   language to another language, and run again. Expected: each explanation shows
   "Review priority N/5", the order is highest first, and the text is in the
   chosen language.

## B. OpenAI (H-15)

1. "Add provider". Kind: OpenAI-compatible. Base URL `https://api.openai.com/v1`.
   Model: a current model from OpenAI's list that supports structured outputs.
   Paste the key. Save and allow the permission.
2. "Test connection". Expected: connected, and the structured output line says
   JSON schema mode (best). If it says "JSON mode only" or "prompt only", the
   strict schema was rejected: write down the Activity log text and the model
   name.
3. Repeat steps A3 to A5 with this provider active (use "AI provider" in the
   dialog header to switch).

## C. After the test

- Delete the test keys at the provider, and in settings choose Delete on each
  provider (this also removes the saved key).
- Revoke the extension's permission for the provider address if you keep the
  extension installed.

## Record the result

Send the results back with no keys, and with screenshots trimmed to the dialog.
One line each is enough:

| Check | Pass or fail | Notes (message text, model name) |
| --- | --- | --- |
| A2 Anthropic Test connection | | |
| A3 Anthropic explanations | | |
| A4 Anthropic cache | | |
| A5 Anthropic ranking and language | | |
| B2 OpenAI Test connection and format | | |
| B3 OpenAI explanations, ranking, language | | |

Failures to look for: a section with no explanation, a "did not return valid
JSON" style error, a rating missing, a reply in the wrong language, or a
long wait with no progress text.
