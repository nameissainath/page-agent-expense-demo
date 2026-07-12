# Page Agent Demo — FinFlow Expense Portal

A simple demo that shows **AI filling a web form using natural language**.

You type a sentence like *"Fill name John, amount 100, category Travel, then submit"* — and the AI fills the form for you. No manual clicking.

Built with [Page Agent](https://github.com/alibaba/page-agent) — a JavaScript library that adds an AI agent to any webpage.

---

## What’s in this folder

| File | What it does |
|------|--------------|
| `index-OpenAI.html` | Uses **your OpenAI API key** (gpt-4o, gpt-5.2, etc.) |
| `index-DemoFreeLLM.html` | Uses Page Agent’s **free demo LLM** — no API key needed |

---

## How to run

**Option 1 — Open directly**  
Double-click `index-OpenAI.html` in your browser.

**Option 2 — Local server (better for demo)**  
```bash
npx --yes serve .
```
Then open `http://localhost:3000/index-OpenAI.html`

---

## How to use (OpenAI version)

1. Open `index-OpenAI.html`
2. Paste your OpenAI API key in the left panel
3. Click **Connect OpenAI Agent**
4. Copy a test prompt from the left (click any card)
5. Paste it into the **Page Agent panel** (bottom-right)
6. Press Enter — watch the form fill automatically

---

## What Page Agent does

- Runs **inside the browser** — no Python, no browser extension needed
- Reads the page as **text/DOM** — no screenshots
- Works with **your own LLM** (OpenAI, Claude, Ollama, etc.)
- One script tag can turn any webpage into an AI-powered app

---

## Demo prompts (try these)

**Full form:**
> Fill the expense report with: Full Name John Smith, Employee ID EMP-2048, Email john.smith@company.com, Department Engineering, Manager Sarah Chen, Expense Date 2026-07-05, Project Code PRJ-204, Expense Type Hotel, Category Travel, Amount 342.50, Currency USD, Vendor Marriott Downtown, Description 2-night stay for client meeting in Austin, Payment Method Company Card, Priority High, Trip Type Domestic, check Reimbursable and Receipt attached, Approval Notes Client meeting approved by manager. Then submit the form.

**Quick test:**
> Fill name John, amount 100, category Travel, then submit.

---

## Note

- API key is stored only in your browser session (local demo)
- For production, never put API keys in frontend code — use a backend proxy
- CDN version used: `page-agent@1.11.0` (add `?lang=en-US` for English UI)

---

## Links

- [Page Agent GitHub](https://github.com/alibaba/page-agent)
- [Page Agent Docs](https://alibaba.github.io/page-agent/)
