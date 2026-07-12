/**
 * My Page Agent — UNIVERSAL CONTENT SCRIPT v2 (the "hands and eyes")
 * ===================================================================
 * Goal: work on real-world frontends, not just clean HTML:
 *
 *  FRAMEWORKS   React / Next.js / Vue / Angular / Svelte / plain HTML
 *               (native value setters + full event sequences so
 *               controlled inputs and ngModel/v-model all register)
 *  WIDGETS      native input/select/textarea/button
 *               ARIA widgets: combobox, listbox, option, menuitem,
 *               checkbox, radio, switch, tab, slider, treeitem…
 *               (covers Radix/shadcn, Headless UI, MUI, Ant Design,
 *               Chakra — via the two-step "click trigger → click option"
 *               flow; options rendered in portals are still found
 *               because we scan the whole document every observation)
 *  RICH TEXT    [contenteditable] editors — Draft.js, ProseMirror,
 *               Slate, Quill, TipTap, LinkedIn/Gmail style boxes
 *  STRUCTURE    open shadow DOM, same-origin iframes, modals/portals,
 *               below-the-fold elements (scroll action)
 *  FEEDBACK     surfaces validation errors / toasts (role=alert,
 *               aria-live) so the LLM can react to form errors
 *
 * Still intentionally STATELESS — all task memory lives in background.js.
 *
 * Known hard limits (browser security / by design — see README):
 * cross-origin iframes, closed shadow roots, canvas-drawn UIs
 * (Google Docs, Flutter Web), file pickers, CAPTCHAs.
 */

'use strict';

const MAX_ELEMENTS = 150;

let indexed = []; // index → live element reference (rebuilt every observe)

/* ================================================================
 * 1. OBSERVE — collect interactive elements everywhere
 * ================================================================ */

const INTERACTIVE_SELECTOR = [
  'input:not([type=hidden])', 'select', 'textarea', 'button', 'a[href]', 'summary',
  '[contenteditable]:not([contenteditable=false])',
  '[role=button]', '[role=link]', '[role=checkbox]', '[role=radio]', '[role=switch]',
  '[role=combobox]', '[role=listbox]', '[role=option]', '[role=searchbox]', '[role=textbox]',
  '[role=menuitem]', '[role=menuitemcheckbox]', '[role=menuitemradio]',
  '[role=tab]', '[role=treeitem]', '[role=slider]', '[role=spinbutton]',
  '[tabindex]:not([tabindex="-1"])', '[onclick]',
].join(',');

// controls we always keep, even nested inside another interactive element
const ALWAYS_KEEP =
  'input,select,textarea,[role=option],[role=menuitem],[role=menuitemcheckbox],' +
  '[role=menuitemradio],[role=tab],[role=treeitem],[contenteditable]';

function isVisible(el) {
  try {
    if (el.closest('[aria-hidden="true"]')) return false;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    if (typeof el.checkVisibility === 'function')
      return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    const s = getComputedStyle(el);
    return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0';
  } catch { return false; }
}

/** Walk document + open shadow roots + same-origin iframes, in document order. */
function collect(root, out, seen) {
  let all;
  try { all = root.querySelectorAll('*'); } catch { return; }
  for (const el of all) {
    if (el.shadowRoot) collect(el.shadowRoot, out, seen);          // open shadow DOM
    if (el.tagName === 'IFRAME') {
      try { if (el.contentDocument) collect(el.contentDocument, out, seen); } catch { /* cross-origin */ }
    }
    if (!el.matches(INTERACTIVE_SELECTOR) || !isVisible(el)) continue;

    // dedupe: skip decorations inside an already-captured ancestor
    let p = el.parentElement, redundant = false;
    while (p) {
      if (seen.has(p)) { redundant = !el.matches(ALWAYS_KEEP); break; }
      p = p.parentElement;
    }
    if (redundant) continue;

    seen.add(el);
    out.push(el);
  }
}

/** Resolve a human label for any element (10 strategies, best first). */
function getLabel(el) {
  const doc = el.getRootNode();
  const byIds = el.getAttribute('aria-labelledby');
  if (byIds) {
    const t = byIds.split(/\s+/)
      .map(id => doc.getElementById?.(id)?.textContent?.trim()).filter(Boolean).join(' ');
    if (t) return t;
  }
  const aria = el.getAttribute('aria-label'); if (aria) return aria.trim();
  if (el.id) {
    const l = doc.querySelector?.(`label[for="${CSS.escape(el.id)}"]`);
    if (l) return l.textContent.trim();
  }
  const wrap = el.closest('label'); if (wrap) return wrap.textContent.trim().slice(0, 80);
  return el.getAttribute('placeholder') || el.getAttribute('data-placeholder')
    || el.getAttribute('title') || el.getAttribute('name')
    || el.getAttribute('data-testid') || '';
}

const clip = (s, n = 80) => (s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** One-line description of an element for the LLM. */
function describe(el, i) {
  const tag = el.tagName.toLowerCase();
  const role = el.getAttribute('role');
  const label = clip(getLabel(el), 60);
  const fold = el.getBoundingClientRect().top > innerHeight ? ' ⇩below-fold' : '';
  const exp = el.getAttribute('aria-expanded');
  const expanded = exp !== null ? ` expanded=${exp}` : '';

  if (el.isContentEditable)
    return `[${i}] richtext label="${label}" text="${clip(el.textContent, 60)}"${fold}`;

  if (tag === 'input') {
    const t = el.type || 'text';
    if (t === 'checkbox' || t === 'radio')
      return `[${i}] input(${t}) label="${label}" checked=${el.checked}${fold}`;
    return `[${i}] input(${t}) label="${label}" value="${clip(el.value, 40)}"${fold}`;
  }
  if (tag === 'select') {
    const opts = [...el.options].map(o => clip(o.text || o.value, 30)).filter(Boolean);
    const shown = opts.slice(0, 15).join(' | ') + (opts.length > 15 ? ` …+${opts.length - 15}` : '');
    return `[${i}] select label="${label}" value="${clip(el.selectedOptions[0]?.text || el.value, 30)}" options: ${shown}${fold}`;
  }
  if (tag === 'textarea')
    return `[${i}] textarea label="${label}" value="${clip(el.value, 50)}"${fold}`;

  if (role) {
    const checked = el.getAttribute('aria-checked');
    const selected = el.getAttribute('aria-selected');
    const state = (checked !== null ? ` checked=${checked}` : '') +
                  (selected !== null ? ` selected=${selected}` : '');
    const text = clip(el.innerText || label, 50);
    return `[${i}] ${role} "${text}"${label && label !== text ? ` label="${label}"` : ''}${state}${expanded}${fold}`;
  }

  const text = clip(el.innerText || el.value || label, 60);
  return `[${i}] ${tag} "${text}"${expanded}${fold}`;
}

/** Visible alerts / validation errors / toasts — crucial feedback for forms. */
function pageMessages() {
  const nodes = document.querySelectorAll(
    '[role=alert], [role=status], [aria-live=assertive], [aria-live=polite], .error, .invalid-feedback');
  const msgs = [...nodes].filter(isVisible).map(n => clip(n.textContent, 100)).filter(Boolean);
  return [...new Set(msgs)].slice(0, 5);
}

function snapshot() {
  const seen = new Set();
  const els = [];
  collect(document, els, seen);
  indexed = els.slice(0, MAX_ELEMENTS);

  const lines = indexed.map((el, i) => describe(el, i));
  if (els.length > MAX_ELEMENTS)
    lines.push(`(…${els.length - MAX_ELEMENTS} more elements — use scroll to reveal)`);

  // context that changes agent decisions
  const modal = document.querySelector('dialog[open], [role=dialog][aria-modal="true"]');
  const listboxOpen = [...document.querySelectorAll('[role=listbox],[role=menu]')].some(isVisible);
  const notes = [];
  if (modal && isVisible(modal)) notes.push('⚠ A MODAL DIALOG IS OPEN — interact with its elements first.');
  if (listboxOpen) notes.push('⚠ A DROPDOWN/MENU IS OPEN — its options are in the element list; click one.');
  const msgs = pageMessages();
  if (msgs.length) notes.push('PAGE MESSAGES: ' + msgs.join(' | '));

  return {
    url: location.href,
    title: document.title,
    notes: notes.join('\n'),
    elements: lines.join('\n'),
  };
}

/* ================================================================
 * 2. ACT — framework-proof interactions
 * ================================================================ */

function flash(el) {
  try {
    const old = el.style.outline;
    el.style.outline = '3px solid #6d28d9';
    setTimeout(() => { el.style.outline = old; }, 600);
  } catch { /* ignore */ }
}

/** Full pointer sequence — Radix & friends open menus on pointerdown, not click. */
function realisticClick(el) {
  const r = el.getBoundingClientRect();
  const o = { bubbles: true, cancelable: true, composed: true, view: window,
    clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
  for (const [C, t] of [
    [PointerEvent, 'pointerover'], [MouseEvent, 'mouseover'],
    [PointerEvent, 'pointerdown'], [MouseEvent, 'mousedown'],
  ]) el.dispatchEvent(new C(t, o));
  el.focus?.({ preventScroll: true });
  for (const [C, t] of [
    [PointerEvent, 'pointerup'], [MouseEvent, 'mouseup'],
  ]) el.dispatchEvent(new C(t, o));
  el.click?.() ?? el.dispatchEvent(new MouseEvent('click', o));
}

/** React/Vue/Angular-safe value set for input | textarea | select. */
function setNativeValue(el, value) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
    : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter ? setter.call(el, value) : (el.value = value);
  el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
}

/** Fill a native <select>: match by value, exact text, then partial text. */
function fillSelect(el, text) {
  const want = String(text).trim().toLowerCase();
  const opts = [...el.options];
  const hit = opts.find(o => o.value.toLowerCase() === want)
    || opts.find(o => o.text.trim().toLowerCase() === want)
    || opts.find(o => o.text.trim().toLowerCase().includes(want));
  if (!hit) return { ok: false, error: `no option matching "${text}". Options: ${opts.map(o => o.text.trim()).join(' | ')}` };
  setNativeValue(el, hit.value);
  return { ok: true, did: `selected "${hit.text.trim()}"` };
}

/** Fill contenteditable rich-text editors (Draft.js / ProseMirror / Slate / Quill…). */
function fillRichText(el, text) {
  el.focus();
  const doc = el.ownerDocument;
  const sel = doc.getSelection();
  const range = doc.createRange();
  range.selectNodeContents(el);
  sel.removeAllRanges();
  sel.addRange(range);
  // execCommand fires proper beforeinput/input events → editor state libs update
  let ok = false;
  try { ok = doc.execCommand('insertText', false, text); } catch { /* deprecated but works */ }
  if (!ok) {
    el.textContent = text;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: text }));
  }
  return { ok: true, did: `typed into rich-text editor` };
}

const KEYS = {
  Enter: 'Enter', Escape: 'Escape', Tab: 'Tab', Backspace: 'Backspace',
  ArrowDown: 'ArrowDown', ArrowUp: 'ArrowUp', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight',
  ' ': 'Space', Space: 'Space',
};
function pressKey(el, key) {
  const target = el || document.activeElement || document.body;
  const init = { key, code: KEYS[key] || key, bubbles: true, cancelable: true, composed: true };
  target.dispatchEvent(new KeyboardEvent('keydown', init));
  target.dispatchEvent(new KeyboardEvent('keypress', init));
  target.dispatchEvent(new KeyboardEvent('keyup', init));
  return { ok: true, did: `pressed ${key}` };
}

async function execute(a) {
  // actions that don't need an element
  if (a.action === 'wait') { await new Promise(r => setTimeout(r, 1200)); return { ok: true, did: 'waited 1.2s' }; }
  if (a.action === 'scroll' && a.index === undefined) {
    const dy = (a.direction === 'up' ? -1 : 1) * innerHeight * 0.8;
    window.scrollBy({ top: dy, behavior: 'instant' });
    return { ok: true, did: `scrolled ${a.direction || 'down'}` };
  }
  if (a.action === 'press' && a.index === undefined) return pressKey(null, a.key || 'Enter');

  const el = indexed[a.index];
  if (!el) return { ok: false, error: `no element at index ${a.index} — page changed, re-observe` };
  if (!el.isConnected) return { ok: false, error: `element [${a.index}] was removed by the app (re-render) — re-observe` };

  try {
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    flash(el);

    switch (a.action) {
      case 'click':
        realisticClick(el);
        return { ok: true, did: `clicked [${a.index}]` };

      case 'hover': {
        const r = el.getBoundingClientRect();
        const o = { bubbles: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
        el.dispatchEvent(new PointerEvent('pointerover', o));
        el.dispatchEvent(new MouseEvent('mouseover', o));
        el.dispatchEvent(new MouseEvent('mousemove', o));
        return { ok: true, did: `hovered [${a.index}]` };
      }

      case 'press':
        el.focus?.();
        return pressKey(el, a.key || 'Enter');

      case 'scroll':
        return { ok: true, did: `scrolled [${a.index}] into view` };

      case 'fill': {
        const text = a.text ?? '';
        // custom + native toggles
        const role = el.getAttribute('role');
        if (el.type === 'checkbox' || el.type === 'radio' ||
            role === 'checkbox' || role === 'radio' || role === 'switch') {
          const cur = el.checked ?? (el.getAttribute('aria-checked') === 'true');
          if (cur !== (String(text) === 'true')) realisticClick(el);
          return { ok: true, did: `set [${a.index}] to ${text}` };
        }
        if (el.tagName === 'SELECT') return fillSelect(el, text);
        if (el.isContentEditable) return fillRichText(el, text);
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
          el.focus();
          setNativeValue(el, text);
          return { ok: true, did: `filled [${a.index}] with "${clip(text, 50)}"` };
        }
        // role=textbox that isn't input/contenteditable (rare)
        el.textContent = text;
        el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
        return { ok: true, did: `set text of [${a.index}]` };
      }

      default:
        return { ok: false, error: `unknown action "${a.action}"` };
    }
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

/* ================================================================
 * 3. Wiring to the background brain (unchanged contract)
 * ================================================================ */

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'GET_DOM') { sendResponse(snapshot()); return; }
  if (msg.type === 'EXECUTE_ACTION') { execute(msg.action).then(sendResponse); return true; }
});

chrome.runtime.sendMessage({ type: 'CONTENT_READY', url: location.href }).catch(() => {});
