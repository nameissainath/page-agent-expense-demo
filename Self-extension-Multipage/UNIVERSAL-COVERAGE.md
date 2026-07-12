# Universal content.js v2 — Coverage Matrix

## ✅ Handled now

| Category | What | How |
|---|---|---|
| Frameworks | React / Next.js / Vue / Angular / Svelte / plain HTML | native value setters + input/change events (controlled inputs & v-model/ngModel register) |
| Native widgets | input (all types), select, textarea, button, links | direct |
| Select matching | by value → exact text → partial text | `fillSelect()` |
| Custom dropdowns | Radix/shadcn, Headless UI, MUI, Ant Design, Chakra | two-step: click trigger → options appear (even in portals, whole doc rescanned) → click option; ArrowDown fallback |
| ARIA widgets | combobox, listbox, option, menu items, tabs, switch, slider, treeitem, custom checkbox/radio | role-based detection + realistic pointer sequence (pointerdown first — Radix opens on pointerdown) |
| Rich text | contenteditable: Draft.js, ProseMirror, Slate, Quill, TipTap, LinkedIn/Gmail-style boxes | select-all + execCommand('insertText') with InputEvent fallback |
| Shadow DOM | open shadow roots (web components) | recursive traversal |
| iframes | same-origin | recursive traversal + `all_frames: true` |
| Modals/portals | dialog[open], role=dialog, toast/alert regions | detected + flagged to LLM as PAGE NOTES |
| Validation errors | role=alert, aria-live, .error | surfaced so the LLM fixes fields |
| Below-the-fold | long pages, hidden content | ⇩ markers + scroll action (page or element) |
| Keyboard | Enter, Escape, Tab, Arrows | press action |
| Hover menus | pointerover/mouseover/mousemove | hover action |
| Stale elements | React re-renders between observe/act | isConnected check → re-observe |
| Labels | aria-labelledby, aria-label, label[for], wrapping label, placeholder, title, name, data-testid | 10-strategy resolver |
| SPA soft navigation | next/link, router.push | content script survives; snapshot shows new URL |
| Hard navigation | full page loads | background brain keeps state (unchanged v1 behavior) |

## ⚠️ Hard limits (browser security or by design)
- Cross-origin iframes (browser blocks all access — nothing can fix this in-page)
- Closed shadow roots (component author opted out)
- Canvas-drawn UIs: Google Docs/Sheets, Flutter Web (no DOM to read → needs vision models)
- File upload pickers (OS dialog, not scriptable)
- Drag-and-drop, canvas signatures
- CAPTCHAs / bot walls (by design — don't automate around them)
- Sites whose ToS ban automation (LinkedIn etc.) — technical ability ≠ permission

## Files changed vs v1
- `content.js` — rewritten (v1 kept as `content.v1-basic.js.bak`)
- `background.js` — new action schema in system prompt + PAGE NOTES in context
- `manifest.json` — `all_frames: true`
