/**
 * My Page Agent — BACKGROUND SERVICE WORKER (the "brain")
 * --------------------------------------------------------
 * This is where the multi-page magic lives:
 *
 *   - Task state (goal, history, status) is held HERE, not in any page.
 *   - Loop: observe page → ask LLM for next action → execute → repeat.
 *   - When an action causes a real navigation, the page dies, a fresh
 *     content script loads on the new page, and this loop just keeps
 *     going with full memory of everything done so far.
 *   - State is mirrored to chrome.storage.session so it survives
 *     Chrome killing/restarting this service worker (MV3 does that).
 *
 * Same architecture as Alibaba's official Page Agent Ext, minus the
 * multi-tab/MCP features — built from scratch, fully yours to audit.
 */

const MAX_STEPS = 25;

let state = null;      // { task, config, tabId, history[], status, step }
let loopActive = false;

// ---------- state persistence (survives service-worker restarts) ----------
async function save() { await chrome.storage.session.set({ agentState: state }); }
async function load() {
  if (!state) state = (await chrome.storage.session.get('agentState')).agentState || null;
  return state;
}
function log(role, text) {
  if (!state) return;
  state.history.push({ t: Date.now(), role, text });
  if (state.history.length > 80) state.history.shift();
  save();
}

// ---------- messaging (popup + content scripts) ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    await load();

    if (msg.type === 'START_TASK') {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      state = {
        task: msg.task, config: msg.config, tabId: tab.id,
        history: [], status: 'running', step: 0,
      };
      log('system', `task started on ${tab.url}`);
      runLoop();
      sendResponse({ ok: true });

    } else if (msg.type === 'STOP_TASK') {
      if (state && state.status === 'running') {
        state.status = 'stopped';
        log('system', 'stopped by user');
      }
      sendResponse({ ok: true });

    } else if (msg.type === 'GET_STATE') {
      sendResponse(state);

    } else if (msg.type === 'CONTENT_READY') {
      // A page just loaded. If our task is running on that tab and the loop
      // was killed by a service-worker restart, resume it.
      if (state?.status === 'running' && sender.tab?.id === state.tabId && !loopActive) {
        log('system', `new page ready: ${msg.url} — continuing task`);
        runLoop();
      }
      sendResponse({ ok: true });
    }
  })();
  return true; // keep sendResponse alive for async
});

// ---------- the agent loop ----------
async function runLoop() {
  if (loopActive) return;
  loopActive = true;
  try {
    while (state && state.status === 'running') {
      if (++state.step > MAX_STEPS) {
        state.status = 'failed';
        log('system', `gave up after ${MAX_STEPS} steps`);
        break;
      }

      // 1. OBSERVE (retry: right after navigation the content script may not be ready)
      const obs = await observe(state.tabId);
      if (!obs) {
        state.status = 'failed';
        log('system', 'cannot read page — tab closed, or content script blocked (see README re: file:// access)');
        break;
      }

      // 2. DECIDE
      let action;
      try {
        action = await decide(obs);
      } catch (e) {
        state.status = 'failed';
        log('system', 'LLM error: ' + e.message);
        break;
      }
      log('agent', `${action.thought || ''} → ${action.action}` +
        (action.index !== undefined ? ` [${action.index}]` : '') +
        (action.text !== undefined ? ` "${action.text}"` : ''));

      if (action.action === 'done') { state.status = 'done'; log('system', '✅ ' + (action.message || 'task complete')); break; }
      if (action.action === 'fail') { state.status = 'failed'; log('system', '❌ ' + (action.message || 'agent gave up')); break; }

      // 3. ACT
      const result = await act(state.tabId, action);
      log('page', result.ok ? result.did : 'error: ' + result.error);

      // 4. Let the page react / possibly navigate, then loop again.
      await settle(state.tabId);
    }
  } catch (e) {
    if (state) { state.status = 'failed'; log('system', 'loop crashed: ' + String(e)); }
  } finally {
    loopActive = false;
    await save();
  }
}

async function observe(tabId, attempts = 10) {
  for (let i = 0; i < attempts; i++) {
    try { return await chrome.tabs.sendMessage(tabId, { type: 'GET_DOM' }); }
    catch { await sleep(400); }
  }
  return null;
}

async function act(tabId, action) {
  try { return await chrome.tabs.sendMessage(tabId, { type: 'EXECUTE_ACTION', action }); }
  catch (e) { return { ok: true, did: '(page navigated during action — continuing on new page)' }; }
}

async function settle(tabId) {
  await sleep(900);
  for (let i = 0; i < 20; i++) {  // if a navigation is in flight, wait for it
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || tab.status === 'complete') return;
    await sleep(500);
  }
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------- the LLM (any OpenAI-compatible endpoint) ----------
const SYSTEM_PROMPT = `You are a web GUI agent operating a real browser page.
You receive: the TASK, the current page's interactive elements (each with an index),
page notes (open modals/dropdowns, validation errors), and the actions already
taken (possibly on PREVIOUS pages — tasks span multiple pages).

Reply with ONLY one JSON object, no markdown fences, in one of these forms:
{"thought":"...","action":"fill","index":3,"text":"value"}
{"thought":"...","action":"click","index":7}
{"thought":"...","action":"press","index":3,"key":"Enter"}
{"thought":"...","action":"hover","index":9}
{"thought":"...","action":"scroll","direction":"down"}
{"thought":"...","action":"scroll","index":12}
{"thought":"...","action":"wait"}
{"thought":"...","action":"done","message":"what was accomplished"}
{"thought":"...","action":"fail","message":"why it cannot be done"}

Element/widget strategies:
- "fill" works on: input/textarea (types text), select (text = option text or value),
  checkbox/radio/switch (text = "true"/"false"), richtext editors (types text).
- CUSTOM DROPDOWNS (combobox / a button with expanded=false): first "click" the
  trigger. The NEXT observation will list the appeared options ([N] option "...").
  Then "click" the matching option. If no options appear, try press ArrowDown.
- Dates: for input(date) use YYYY-MM-DD.
- If an element you need is marked ⇩below-fold or missing, use "scroll".
- If PAGE MESSAGES show a validation error, fix that field before proceeding.
- If a MODAL is open, deal with the modal's elements first.

Rules:
- ONE action per reply.
- Element indices are rebuilt every observation — never reuse indices from earlier steps.
- Fill EVERY field the task mentions on the current page BEFORE clicking a button that navigates or submits.
- After a navigation, continue the REMAINING part of the task on the new page. Never redo completed steps.
- When the task's goal is visibly achieved (e.g. a success message), reply "done".`;

async function decide(obs) {
  const historyText = state.history
    .filter(h => h.role !== 'system')
    .map(h => `${h.role}: ${h.text}`)
    .slice(-14)
    .join('\n') || '(none yet)';

  const user = `TASK:\n${state.task}\n\nCURRENT PAGE: ${obs.title} — ${obs.url}` +
    (obs.notes ? `\n\nPAGE NOTES:\n${obs.notes}` : '') +
    `\n\nINTERACTIVE ELEMENTS:\n${obs.elements}\n\nACTIONS SO FAR (may include previous pages):\n${historyText}\n\nSingle next action, JSON only:`;

  const res = await fetch(state.config.baseURL.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + state.config.apiKey,
    },
    body: JSON.stringify({
      model: state.config.model,
      temperature: 0,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: user },
      ],
    }),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
  const data = await res.json();
  const raw = (data.choices?.[0]?.message?.content || '').replace(/```json|```/g, '').trim();
  const s = raw.indexOf('{'), e = raw.lastIndexOf('}');
  if (s === -1 || e === -1) throw new Error('LLM did not return JSON: ' + raw.slice(0, 120));
  return JSON.parse(raw.slice(s, e + 1));
}
