# 📋 Context Keeper — AI Chat Transfer Extension

Copy your conversation from any AI and paste it into any other AI — without re-explaining everything.  
Works on Claude, ChatGPT, Gemini, Grok, Perplexity, and DeepSeek.

**100% local. No servers. No tracking. No accounts.**

---

## 🚀 How to Install (Chrome / Edge / Brave)

1. Download and unzip this folder somewhere on your computer
2. Open Chrome and go to: `chrome://extensions`
3. Turn on **"Developer mode"** (toggle in the top-right corner)
4. Click **"Load unpacked"**
5. Select this `context-keeper` folder
6. Done — the 📋 icon appears in your toolbar

---

## 🎯 How to Use

1. Go to any AI chat (claude.ai, chatgpt.com, gemini.google.com, etc.)
2. Have a conversation
3. Click the **📋 Copy Context** button at the bottom-right of the page
4. Choose **Full Context** (everything) or **Smart Summary** (shorter)
5. Click **Copy to Clipboard**
6. Open any other AI, paste, send — it picks up right where you left off

---

## 📂 What Each File Does

```
context-keeper/
├── manifest.json     ← Tells Chrome what this extension is, what
│                       permissions it needs, and which pages to run on.
│                       Only one permission: "clipboardWrite" (to copy text).
│
├── content.js        ← THE MAIN BRAIN. Chrome injects this into every AI
│                       page you visit. It:
│                         1. Detects which AI site you're on
│                         2. Adds the floating Copy Context button
│                         3. Reads messages from the page's HTML
│                         4. Formats them into a paste-ready prompt
│                         5. Shows the modal with copy buttons
│
├── styles.css        ← All the visual styling for the floating button,
│                       the modal popup, the badges, and toast notifications.
│                       Every class starts with "ctxk-" so it doesn't
│                       accidentally override the AI site's own styles.
│
├── popup.html        ← The small window that appears when you click the
│                       extension icon in the Chrome toolbar. Shows
│                       instructions and status.
│
├── popup.css         ← Styles for the popup window.
│
├── popup.js          ← Detects which site is open and shows a green/grey
│                       status dot in the popup.
│
└── icons/
    ├── icon16.png    ← 16×16 icon (shown in browser tab)
    ├── icon48.png    ← 48×48 icon (shown in extensions list)
    └── icon128.png   ← 128×128 icon (shown in Chrome Web Store)
```

---

## 🔒 Privacy — How We Guarantee No Data Leaves Your Browser

Open `content.js` and search for `fetch(` — you won't find it.  
There are **zero network requests** in this extension.

The only thing that touches the outside world:
- `navigator.clipboard.writeText(text)` — this writes to **your own clipboard**

Everything else — reading the page, building the context text, showing the modal — happens entirely inside your browser tab's memory.

---

## 🔧 How the Message Extraction Works

AI sites are built with React/JavaScript frameworks. Their pages don't reload when you chat — they update the HTML dynamically. We read that HTML using the browser's built-in `document.querySelector()` API.

Each platform gets its own scraper with **3 fallback strategies** in case the site updates its HTML structure:

| Platform    | Primary selector used                        |
|-------------|----------------------------------------------|
| Claude      | `[data-testid="human-turn"]` / `[data-testid="ai-turn"]` |
| ChatGPT     | `[data-message-author-role="user/assistant"]` |
| Gemini      | `.user-query-bubble-with-background` / `.model-response-text` |
| Grok        | `[class*="UserMessage"]` / `[class*="AssistantMessage"]` |
| Perplexity  | `[class*="UserMessage"]` / `[class*="AnswerBody"]` |
| DeepSeek    | `[class*="message-item"]` |

---

## 🛠️ If Messages Don't Extract Correctly

AI sites update their HTML often, which can break selectors. If you see "Could not read messages":

1. Scroll through the full conversation first (so it fully loads)
2. Click Copy Context again
3. If still broken: open `content.js`, find the `extractClaude()` (or relevant) function, and update the CSS selectors to match the site's current HTML

To find the right selectors: right-click a message on the AI site → "Inspect" → look at the HTML classes/attributes on that element.

---

## 📝 Context Format Example

```
📋 CONVERSATION CONTEXT
Source: Claude  |  Date: June 3, 2026  |  Messages: 6
────────────────────────────────────────────────────────

👤 YOU:
I'm building a restaurant website. It needs online ordering.

────────────────────────────────────────────────────────

🤖 CLAUDE:
Great! For online ordering on a restaurant website, you have 
a few good options...

[... more messages ...]

────────────────────────────────────────────────────────
📌 INSTRUCTION:
You are continuing a conversation originally held on Claude.
Read the full context above carefully and continue helping
the user as if you were already part of this conversation.
```
