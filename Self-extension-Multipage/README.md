# Scenario 2 — Multi-page form + SELF-BUILT extension (no Alibaba code)

Same two-page FinFlow app, but the multi-page "brain" is an extension you
own end-to-end (~350 lines, fully auditable). It clones the ARCHITECTURE of
Alibaba's Page Agent Ext without using their code or their Web Store binary.

## Folders
- `demo-app/` — page1.html, page2.html (identical forms, no agent code inside)
- `extension/` — the custom Chrome extension
  - `manifest.json` — MV3, permissions: tabs + storage + host access
  - `background.js` — the BRAIN: task state, LLM calls, observe→decide→act loop
  - `content.js` — the HANDS: DOM snapshot + click/fill on each page
  - `popup.html` / `popup.js` — remote control + live log

## How multi-page survival works (the core idea)
1. Task state lives in the **background service worker**, never in the page.
2. `content.js` is stateless; a fresh copy loads on every page and reports
   `CONTENT_READY`.
3. When the agent clicks "Next" and the browser navigates, the background
   loop just re-observes whatever page is now in the tab and continues —
   with full memory of every action already taken.
4. State is mirrored to `chrome.storage.session`, so even if Chrome kills
   the MV3 service worker mid-task, it resumes.

## Install the extension
1. Chrome → `chrome://extensions`
2. Enable **Developer mode** (top right)
3. **Load unpacked** → select the `extension/` folder

## Run the demo
```bash
cd demo-app
npx --yes serve .
# open http://localhost:3000/page1.html
```
(Serving over http matters: content scripts don't run on file:// URLs unless
you enable "Allow access to file URLs" for the extension.)

1. Click the extension icon (pin it first if hidden).
2. Enter LLM `baseURL`, `model`, `apiKey` — any OpenAI-compatible endpoint
   (OpenAI, DashScope/Qwen, Ollama at `http://localhost:11434/v1`, etc.).
3. Click **▶ Start task on this tab**.
4. Watch: fields fill with a purple flash → Next → real navigation →
   page 2 fills → Submit → status pill turns **done**.
5. Close/reopen the popup anytime — the task doesn't depend on it.

## Production hardening checklist (before real use)
- **Keys:** never store LLM keys in the extension; route LLM calls through
  your backend proxy and use per-user auth.
- **Scope:** change `host_permissions` + content script `matches` from
  `<all_urls>` to your app's domains only.
- **Safety:** add a confirmation gate before clicking anything destructive
  (submit/pay/delete) — mirror Page Agent's "ask before acting" panel.
- **Allowlist:** refuse tasks on domains outside your allowlist.
- **Limits:** MAX_STEPS, per-task timeout, and audit log export are your
  friends (MAX_STEPS is already in background.js).
- **Element indexing:** for complex apps, upgrade the DOM snapshot
  (iframes, shadow DOM, virtualized lists) — this demo covers the common 90%.
