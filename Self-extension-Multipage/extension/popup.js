/**
 * Popup — thin remote control for the background brain.
 * The popup can close at any time; the task does not care.
 */
const $ = (id) => document.getElementById(id);

const DEFAULT_TASK =
  "Fill the employee form: Full Name John Smith, Employee ID EMP-2048, " +
  "Email john.smith@company.com, Department Engineering. " +
  "Click 'Next: Expense Details'. On the expense page fill: Amount 342.50, " +
  "Category Travel, Expense Date 2026-07-05, Description '2-night hotel stay " +
  "for client meeting in Austin', and check Reimbursable. Then click 'Submit Expense'.";

// ---- load / save config ----
chrome.storage.local.get(['cfg', 'task']).then(({ cfg = {}, task }) => {
  $('base').value = cfg.baseURL || 'https://api.openai.com/v1';
  $('model').value = cfg.model || 'gpt-4o-mini';
  $('key').value = cfg.apiKey || '';
  $('task').value = task || DEFAULT_TASK;
});

function saveCfg() {
  const cfg = { baseURL: $('base').value.trim(), model: $('model').value.trim(), apiKey: $('key').value.trim() };
  chrome.storage.local.set({ cfg, task: $('task').value });
  return cfg;
}

// ---- start / stop ----
$('start').onclick = async () => {
  const config = saveCfg();
  if (!config.apiKey) { render({ history: [{ role: 'system', text: 'enter an API key first' }] }); return; }
  await chrome.runtime.sendMessage({ type: 'START_TASK', task: $('task').value, config });
};

$('stop').onclick = () => chrome.runtime.sendMessage({ type: 'STOP_TASK' });

// ---- live state polling ----
function render(state) {
  const pill = $('pill');
  pill.textContent = state?.status || 'idle';
  pill.className = 'pill ' + (state?.status || '');
  if (!state?.history?.length) return;
  $('log').innerHTML = state.history
    .map(h => `<div class="${h.role}">${h.role === 'agent' ? '🤖 ' : h.role === 'page' ? '🖱️ ' : '· '}${escapeHtml(h.text)}</div>`)
    .join('');
  $('log').scrollTop = $('log').scrollHeight;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function poll() {
  const state = await chrome.runtime.sendMessage({ type: 'GET_STATE' }).catch(() => null);
  render(state);
}
poll();
setInterval(poll, 800);
