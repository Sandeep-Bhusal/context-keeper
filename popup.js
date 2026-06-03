// popup.js — runs inside the popup window when you click the toolbar icon.
// It queries the currently active browser tab and shows whether
// Context Keeper is active on that page.

const SUPPORTED_HOSTS = [
  'claude.ai',
  'chatgpt.com',
  'gemini.google.com',
  'grok.com',
  'perplexity.ai',
  'chat.deepseek.com',
];

const HOST_LABELS = {
  'claude.ai':           '🟠 Active on Claude',
  'chatgpt.com':         '🟢 Active on ChatGPT',
  'gemini.google.com':   '🔵 Active on Gemini',
  'grok.com':            '⚫ Active on Grok',
  'perplexity.ai':       '🟣 Active on Perplexity',
  'chat.deepseek.com':   '🔷 Active on DeepSeek',
};

// Ask Chrome: what tab is currently open in the browser window?
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const dot  = document.getElementById('status-dot');
  const text = document.getElementById('status-text');

  if (!tabs || tabs.length === 0) {
    text.textContent = 'No active tab found';
    dot.className = 'status-dot inactive';
    return;
  }

  const url  = tabs[0].url || '';
  const host = new URL(url).hostname;

  // Check if the current tab is a supported AI site
  const match = SUPPORTED_HOSTS.find(h => host.includes(h));

  if (match) {
    dot.className    = 'status-dot active';
    text.textContent = HOST_LABELS[match] || `Active on ${match}`;
    text.style.color = '#a7f3d0';
  } else {
    dot.className    = 'status-dot inactive';
    text.textContent = 'Not on a supported AI page';
    text.style.color = '#6b7280';
  }
});
