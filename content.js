// =====================================================================
// CONTEXT KEEPER — content.js
// ---------------------------------------------------------------------
// This script is injected by Chrome into every AI chat page you visit.
// It does 4 things:
//   1. Detects which AI platform you're on (Claude, ChatGPT, etc.)
//   2. Injects a floating "Copy Context" button into the page
//   3. When you click it, reads all messages from the DOM (HTML structure)
//   4. Formats them into a paste-ready prompt and shows a copy modal
//
// PRIVACY: Everything runs inside your browser tab. No fetch() calls,
// no external servers, no analytics. The only network call is
// navigator.clipboard.writeText() which writes to YOUR clipboard.
// =====================================================================

(function () {
  'use strict';

  // Prevent double-injection if the script somehow runs twice
  if (window.__ctxKeeperLoaded) return;
  window.__ctxKeeperLoaded = true;

  // ===================================================================
  // 1. PLATFORM DETECTION
  // Figure out which AI site we're on so we use the right DOM selectors
  // ===================================================================

  function detectPlatform() {
    const host = window.location.hostname;
    if (host.includes('claude.ai')) return 'claude';
    if (host.includes('chatgpt.com')) return 'chatgpt';
    if (host.includes('gemini.google')) return 'gemini';
    if (host.includes('grok.com')) return 'grok';
    if (host.includes('perplexity.ai')) return 'perplexity';
    if (host.includes('deepseek.com')) return 'deepseek';
    return 'unknown';
  }

  const PLATFORM = detectPlatform();

  const PLATFORM_META = {
    claude: { label: 'Claude', emoji: '🟠', aiName: 'Claude' },
    chatgpt: { label: 'ChatGPT', emoji: '🟢', aiName: 'ChatGPT' },
    gemini: { label: 'Gemini', emoji: '🔵', aiName: 'Gemini' },
    grok: { label: 'Grok', emoji: '⚫', aiName: 'Grok' },
    perplexity: { label: 'Perplexity', emoji: '🟣', aiName: 'Perplexity' },
    deepseek: { label: 'DeepSeek', emoji: '🔷', aiName: 'DeepSeek' },
    unknown: { label: 'AI Chat', emoji: '🤖', aiName: 'AI' },
  };

  // ===================================================================
  // 2. MESSAGE EXTRACTION
  // Each AI platform has different HTML structure (DOM).
  // We have a separate scraper for each, with multiple fallback
  // strategies in case the site updates its HTML.
  // ===================================================================

  // Main entry point — calls the right platform scraper,
  // then falls back to the universal extractor if nothing was found
  function extractMessages() {
    const meta = PLATFORM_META[PLATFORM];
    const aiName = meta.aiName;
    let result = [];

    log(`Platform detected: ${PLATFORM}`);

    switch (PLATFORM) {
      case 'claude': result = extractClaude(); break;
      case 'chatgpt': result = extractChatGPT(); break;
      case 'gemini': result = extractGemini(); break;
      case 'grok': result = extractGrok(); break;
      case 'perplexity': result = extractPerplexity(); break;
      case 'deepseek': result = extractDeepSeek(); break;
    }

    // If platform-specific scraper found real messages, return them
    if (result.length > 0 && !result[0].role.includes('⚠️')) {
      log(`Extracted ${result.length} messages via platform scraper`);
      return result;
    }

    // Otherwise, try the universal DOM walker as a last resort
    log('Platform scraper failed — trying universal DOM walker...');
    const universal = extractUniversal(aiName);
    if (universal.length > 0) {
      log(`Universal extractor found ${universal.length} messages`);
      return universal;
    }

    log('All extraction strategies failed');
    return errorMsg(meta.label);
  }

  // Debug helper — all logs prefixed so you can filter in DevTools
  function log(msg, ...args) {
    console.log(`[CtxKeeper] ${msg}`, ...args);
  }

  // Helper: strips extra whitespace/newlines from message text
  function clean(text) {
    return (text || '').replace(/\n{3,}/g, '\n\n').trim();
  }

  // Helper: takes two NodeLists (user elements + AI elements),
  // sorts them by their visual order on the page (DOM position),
  // then returns an array of {role, content} objects
  function mergeSortByDOMOrder(userEls, aiEls, userName, aiName) {
    const tagged = [
      ...[...userEls].map(el => ({ el, role: userName })),
      ...[...aiEls].map(el => ({ el, role: aiName })),
    ];

    // compareDocumentPosition(B) returns a bitmask.
    // DOCUMENT_POSITION_FOLLOWING (4) means B comes AFTER A in the DOM.
    tagged.sort((a, b) => {
      const pos = a.el.compareDocumentPosition(b.el);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });

    return tagged
      .map(({ el, role }) => ({ role, content: clean(el.innerText || el.textContent) }))
      .filter(m => m.content.length > 3);
  }

  // Helper: remove elements we injected (our own UI) from consideration
  function isOurElement(el) {
    if (!el || !el.id) return false;
    return el.id.startsWith('ctxk-') || el.closest?.('[id^="ctxk-"]');
  }

  // ===================================================================
  // UNIVERSAL DOM WALKER (last-resort fallback for any platform)
  //
  // Strategy: Find the main scrollable conversation area, then walk
  // its children looking for substantial text blocks. Use heuristics
  // to guess user vs AI roles (alternating, length, visual cues).
  // ===================================================================

  function extractUniversal(aiName) {
    // 1. Try to find the conversation container by structure
    const container = findConversationContainer();
    if (!container) {
      log('Universal: could not find a conversation container');
      return [];
    }

    log('Universal: found container', container.tagName, container.className?.slice(0, 60));

    // 2. Collect all "turn" elements — direct children with substantial text
    const turns = [...container.children].filter(el => {
      if (isOurElement(el)) return false;
      const text = clean(el.innerText);
      return text.length > 5;
    });

    if (turns.length === 0) {
      // Try one level deeper — some sites wrap turns in a single inner div
      const inner = container.querySelector('[role="log"], [role="list"], [role="presentation"]')
        || container.firstElementChild;
      if (inner && inner.children.length > 1) {
        const deepTurns = [...inner.children].filter(el => {
          if (isOurElement(el)) return false;
          return clean(el.innerText).length > 5;
        });
        if (deepTurns.length > 0) {
          return deepTurns.map((el, i) => ({
            role: guessRole(el, i, aiName),
            content: clean(el.innerText),
          })).filter(m => m.content.length > 3);
        }
      }
      return [];
    }

    return turns.map((el, i) => ({
      role: guessRole(el, i, aiName),
      content: clean(el.innerText),
    })).filter(m => m.content.length > 3);
  }

  // Heuristic: find the main scrollable container that holds conversation turns
  function findConversationContainer() {
    // Look for common conversation-area patterns (ordered by reliability)
    const candidates = [
      // ARIA roles
      ...document.querySelectorAll('[role="log"]'),
      ...document.querySelectorAll('[role="list"][aria-label*="conversation" i]'),
      ...document.querySelectorAll('[role="list"][aria-label*="chat" i]'),
      ...document.querySelectorAll('[role="main"] [role="presentation"]'),
      // data attributes
      ...document.querySelectorAll('[data-testid*="conversation" i]'),
      ...document.querySelectorAll('[data-testid*="chat-messages" i]'),
      ...document.querySelectorAll('[data-testid*="thread" i]'),
      // class patterns
      ...document.querySelectorAll('[class*="thread" i]'),
      ...document.querySelectorAll('[class*="messages-list" i]'),
      ...document.querySelectorAll('[class*="chat-messages" i]'),
    ].filter(el => !isOurElement(el));

    // Pick the candidate with the most direct children that have text
    let best = null;
    let bestScore = 0;

    for (const el of candidates) {
      const textKids = [...el.children].filter(c => clean(c.innerText).length > 10);
      if (textKids.length > bestScore) {
        bestScore = textKids.length;
        best = el;
      }
    }

    if (best) return best;

    // Last resort: look for the largest scrollable container inside #root or main
    const root = document.getElementById('root') || document.querySelector('main') || document.body;
    const scrollables = root.querySelectorAll('div, section');
    let fallback = null;
    let fallbackKids = 0;

    for (const el of scrollables) {
      if (isOurElement(el)) continue;
      // Must be scrollable or very tall
      const hasScroll = el.scrollHeight > el.clientHeight + 100;
      const isLarge = el.scrollHeight > 500;
      if (!hasScroll && !isLarge) continue;

      const textChildren = [...el.children].filter(c => {
        if (isOurElement(c)) return false;
        return clean(c.innerText).length > 10;
      });

      // We want containers with multiple text children (likely message turns)
      if (textChildren.length > fallbackKids && textChildren.length >= 2) {
        fallbackKids = textChildren.length;
        fallback = el;
      }
    }

    return fallback;
  }

  // Heuristic: guess if an element is a user message or an AI message
  function guessRole(el, index, aiName) {
    const attrs = (el.className || '') + ' ' + (el.getAttribute('data-testid') || '')
      + ' ' + (el.getAttribute('data-role') || '') + ' ' + (el.getAttribute('data-message-author-role') || '')
      + ' ' + (el.getAttribute('data-message-role') || '');
    const lower = attrs.toLowerCase();

    // Check for explicit role markers in attributes
    if (lower.includes('user') || lower.includes('human')) return 'You';
    if (lower.includes('assistant') || lower.includes('bot') || lower.includes('model')
      || lower.includes('ai') || lower.includes(aiName.toLowerCase())) return aiName;

    // Check child elements for role markers (avatars, labels)
    const innerHtml = el.innerHTML?.toLowerCase() || '';
    if (innerHtml.includes('you') && el.querySelector('img, svg, [class*="avatar"]')) return 'You';

    // Check for nested data-role attributes on child elements
    const childWithRole = el.querySelector('[data-role], [data-message-role], [data-message-author-role]');
    if (childWithRole) {
      const childRole = (childWithRole.getAttribute('data-role')
        || childWithRole.getAttribute('data-message-role')
        || childWithRole.getAttribute('data-message-author-role') || '').toLowerCase();
      if (childRole === 'user' || childRole === 'human') return 'You';
      if (childRole === 'assistant' || childRole === 'bot') return aiName;
    }

    // Fallback: alternate starting with user
    return index % 2 === 0 ? 'You' : aiName;
  }

  // ===================================================================
  // STRUCTURAL WALK-UP EXTRACTOR
  // When platform-specific selectors find user messages but miss AI
  // responses, this walks up the DOM from known user elements to find
  // the conversation container, then extracts ALL turns from it.
  // ===================================================================

  function extractByStructuralWalk(userEls, aiName) {
    if (userEls.length === 0) return [];

    // Strategy 1: Walk up to find a common ancestor containing all user messages
    let container = userEls[0].parentElement;
    for (let depth = 0; depth < 12; depth++) {
      if (!container || container === document.body) break;
      const containedCount = [...userEls].filter(el => container.contains(el)).length;
      if (containedCount >= Math.max(userEls.length, 2)) {
        const turns = [...container.children].filter(el => {
          if (isOurElement(el)) return false;
          return clean(el.innerText).length > 5;
        });
        if (turns.length >= 2) {
          log(`Structural walk: found container with ${turns.length} turns at depth ${depth}`);
          return turns.map((el, i) => ({
            role: guessRole(el, i, aiName),
            content: clean(el.innerText),
          })).filter(m => m.content.length > 3);
        }
      }
      container = container.parentElement;
    }

    // Strategy 2: Find AI responses as siblings of user message containers
    const aiResponses = [];
    const processedParents = new Set();
    for (const userEl of userEls) {
      let msgContainer = userEl;
      for (let i = 0; i < 5; i++) {
        if (!msgContainer.parentElement) break;
        const parent = msgContainer.parentElement;
        if (processedParents.has(parent)) break;
        const siblings = [...parent.children].filter(el => !isOurElement(el));
        if (siblings.length >= 2) {
          processedParents.add(parent);
          const idx = siblings.indexOf(msgContainer);
          if (idx >= 0 && idx < siblings.length - 1) {
            const nextEl = siblings[idx + 1];
            const text = clean(nextEl.innerText);
            if (text.length > 10) {
              aiResponses.push(nextEl);
            }
          }
          break;
        }
        msgContainer = parent;
      }
    }

    if (aiResponses.length > 0) {
      log(`Structural walk: found ${aiResponses.length} AI responses via sibling analysis`);
      return mergeSortByDOMOrder(userEls, aiResponses, 'You', aiName);
    }

    return [];
  }

  // --- CLAUDE.AI ---
  // Claude's page is a React SPA. We try many selector strategies in order.
  // IMPORTANT: Conditions require BOTH user AND AI messages to be found
  // before returning — this prevents returning only user messages.
  function extractClaude() {
    log('Trying Claude extraction...');

    // Strategy A: data-testid with current known values (expanded AI selectors)
    const humanA = document.querySelectorAll('[data-testid="user-message"]');
    const aiA = document.querySelectorAll(
      '[data-testid="assistant-message"], [data-testid="bot-message"],'
      + ' [data-testid="ai-message"], [data-testid="claude-message"]'
    );
    if (humanA.length > 0 && aiA.length > 0) {
      log(`Strategy A (data-testid user/assistant-message): ${humanA.length} user + ${aiA.length} AI`);
      return mergeSortByDOMOrder(humanA, aiA, 'You', 'Claude');
    }

    // Strategy B: older data-testid values
    const humanB = document.querySelectorAll('[data-testid="human-turn"]');
    const aiB = document.querySelectorAll('[data-testid="ai-turn"]');
    if (humanB.length > 0 && aiB.length > 0) {
      log(`Strategy B (data-testid human/ai-turn): ${humanB.length} user + ${aiB.length} AI`);
      return mergeSortByDOMOrder(humanB, aiB, 'You', 'Claude');
    }

    // Strategy C: broader data-testid patterns
    const humanC = document.querySelectorAll(
      '[data-testid*="human" i], [data-testid*="user" i]'
    );
    const aiC = document.querySelectorAll(
      '[data-testid*="assistant" i], [data-testid*="ai-turn" i], [data-testid*="claude" i]'
    );
    if (humanC.length > 0 && aiC.length > 0) {
      log(`Strategy C (broad data-testid): ${humanC.length} user + ${aiC.length} AI`);
      return mergeSortByDOMOrder(humanC, aiC, 'You', 'Claude');
    }

    // Strategy D: class names containing role keywords
    const humanD = document.querySelectorAll(
      '[class*="human-turn"], [class*="HumanTurn"], [class*="human_turn"], [class*="UserMessage"], [class*="user-message"]'
    );
    const aiD = document.querySelectorAll(
      '[class*="assistant-turn"], [class*="AssistantTurn"], [class*="assistant_turn"], [class*="AssistantMessage"], [class*="assistant-message"], [class*="claude-response"]'
    );
    if (humanD.length > 0 && aiD.length > 0) {
      log(`Strategy D (class patterns): ${humanD.length} user + ${aiD.length} AI`);
      return mergeSortByDOMOrder(humanD, aiD, 'You', 'Claude');
    }

    // Strategy E: Look for elements with role-indicating data-* attributes
    const roleEls = document.querySelectorAll('[data-role], [data-is-streaming], [data-message-role]');
    if (roleEls.length > 0) {
      log(`Strategy E (data-role attrs): found ${roleEls.length} elements`);
      const messages = [...roleEls].map(el => {
        const role = (el.dataset.role || el.dataset.messageRole || '').toLowerCase();
        return {
          role: (role === 'user' || role === 'human') ? 'You' : 'Claude',
          content: clean(el.innerText),
        };
      }).filter(m => m.content.length > 3);
      // Only return if we have both user and AI messages
      const hasUser = messages.some(m => m.role === 'You');
      const hasAI = messages.some(m => m.role === 'Claude');
      if (messages.length > 0 && hasUser && hasAI) return messages;
    }

    // Strategy F: Find the scrollable chat area and look for alternating content blocks
    const chatContainers = document.querySelectorAll(
      '[class*="conversation"], [class*="Conversation"], [class*="chat-content"],'
      + '[class*="ChatContent"], [class*="thread"], [class*="Thread"],'
      + '[class*="messages"], [class*="Messages"]'
    );
    for (const container of chatContainers) {
      if (isOurElement(container)) continue;
      const kids = [...container.children].filter(el => {
        if (isOurElement(el)) return false;
        return clean(el.innerText).length > 10;
      });
      if (kids.length >= 2) {
        log(`Strategy F (conversation container): found ${kids.length} children`);
        return kids.map((el, i) => ({
          role: guessRole(el, i, 'Claude'),
          content: clean(el.innerText),
        }));
      }
    }

    // Strategy G: Use ARIA roles to find message-like elements
    const ariaEls = document.querySelectorAll(
      '[role="article"], [role="listitem"], [role="row"]'
    );
    const filteredAria = [...ariaEls].filter(el => {
      if (isOurElement(el)) return false;
      return clean(el.innerText).length > 10;
    });
    if (filteredAria.length >= 2) {
      log(`Strategy G (ARIA roles): found ${filteredAria.length} elements`);
      return filteredAria.map((el, i) => ({
        role: guessRole(el, i, 'Claude'),
        content: clean(el.innerText),
      }));
    }

    // Strategy H (structural): Walk up from any detected user messages to find
    // the conversation container, then extract all turns including AI responses.
    // This is the key fallback when specific AI selectors fail but user selectors work.
    const anyUserEls = document.querySelectorAll(
      '[data-testid="user-message"], [data-testid*="human" i], [data-testid*="user" i],'
      + ' [class*="UserMessage"], [class*="user-message"], [class*="human-turn"]'
    );
    if (anyUserEls.length > 0) {
      log(`Strategy H (structural walk-up): found ${anyUserEls.length} user elements, walking up...`);
      const structResult = extractByStructuralWalk(anyUserEls, 'Claude');
      if (structResult.length > 0) return structResult;
    }

    log('All Claude strategies failed');
    // Don't return error yet — the universal fallback will be tried
    return [];
  }

  // --- CHATGPT ---
  // ChatGPT tags every message with data-message-author-role="user"|"assistant"
  // This has been stable for years.
  function extractChatGPT() {
    log('Trying ChatGPT extraction...');

    // Strategy A: data-message-author-role (very reliable)
    const msgEls = document.querySelectorAll('[data-message-author-role]');
    if (msgEls.length > 0) {
      log(`Strategy A (data-message-author-role): ${msgEls.length} messages`);
      return [...msgEls].map(el => {
        const role = el.getAttribute('data-message-author-role');
        return {
          role: role === 'user' ? 'You' : 'ChatGPT',
          content: clean(el.innerText),
        };
      }).filter(m => m.content.length > 2);
    }

    // Strategy B: article elements (older ChatGPT layout)
    const articles = document.querySelectorAll('article[data-testid*="conversation-turn"]');
    if (articles.length > 0) {
      log(`Strategy B (articles): ${articles.length} messages`);
      return [...articles].map((a, i) => ({
        role: i % 2 === 0 ? 'You' : 'ChatGPT',
        content: clean(a.innerText),
      })).filter(m => m.content.length > 2);
    }

    // Strategy C: look for article elements without data-testid
    const allArticles = document.querySelectorAll('article');
    if (allArticles.length >= 2) {
      log(`Strategy C (plain articles): ${allArticles.length} messages`);
      return [...allArticles].map((a, i) => ({
        role: i % 2 === 0 ? 'You' : 'ChatGPT',
        content: clean(a.innerText),
      })).filter(m => m.content.length > 2);
    }

    log('All ChatGPT strategies failed');
    return [];
  }

  // --- GEMINI ---
  function extractGemini() {
    log('Trying Gemini extraction...');

    // Strategy A: known Gemini class names
    const userEls = document.querySelectorAll(
      '.user-query-bubble-with-background, [class*="user-query"], .query-text, [class*="query-content"]'
    );
    const aiEls = document.querySelectorAll(
      '.model-response-text, [class*="model-response"], [class*="response-container"], .response-content, [class*="markdown-main-panel"]'
    );
    if (userEls.length > 0 && aiEls.length > 0) {
      log(`Strategy A (classes): ${userEls.length} user + ${aiEls.length} AI`);
      return mergeSortByDOMOrder(userEls, aiEls, 'You', 'Gemini');
    }

    // Strategy B: message-chunk elements
    const chunks = document.querySelectorAll('message-chunk, [class*="message-chunk"]');
    if (chunks.length > 0) {
      log(`Strategy B (message-chunk): ${chunks.length} elements`);
      return [...chunks].map((el, i) => ({
        role: guessRole(el, i, 'Gemini'),
        content: clean(el.innerText),
      })).filter(m => m.content.length > 2);
    }

    // Strategy C: conversation items
    const items = document.querySelectorAll('[class*="conversation-item"], [class*="ConversationItem"], [class*="turn"]');
    if (items.length > 0) {
      log(`Strategy C (conversation items): ${items.length} elements`);
      return [...items].map((el, i) => ({
        role: i % 2 === 0 ? 'You' : 'Gemini',
        content: clean(el.innerText),
      })).filter(m => m.content.length > 2);
    }

    // Strategy D (structural): Walk up from user elements
    if (userEls.length > 0) {
      log('Gemini: user messages found but no AI — trying structural walk...');
      const structResult = extractByStructuralWalk(userEls, 'Gemini');
      if (structResult.length > 0) return structResult;
    }

    log('All Gemini strategies failed');
    return [];
  }

  // --- GROK ---
  function extractGrok() {
    log('Trying Grok extraction...');

    const userEls = document.querySelectorAll(
      '[class*="UserMessage"], [class*="user-message"], [class*="HumanMessage"], [data-testid*="user"]'
    );
    const aiEls = document.querySelectorAll(
      '[class*="AssistantMessage"], [class*="GrokMessage"], [class*="BotMessage"], [data-testid*="assistant"], [data-testid*="grok"]'
    );
    if (userEls.length > 0 && aiEls.length > 0) {
      log(`Grok: ${userEls.length} user + ${aiEls.length} AI`);
      return mergeSortByDOMOrder(userEls, aiEls, 'You', 'Grok');
    }

    // Structural fallback
    if (userEls.length > 0) {
      log('Grok: user messages found but no AI — trying structural walk...');
      const structResult = extractByStructuralWalk(userEls, 'Grok');
      if (structResult.length > 0) return structResult;
    }

    log('Grok strategies failed');
    return [];
  }

  // --- PERPLEXITY ---
  function extractPerplexity() {
    log('Trying Perplexity extraction...');

    const userEls = document.querySelectorAll(
      '[class*="UserMessage"], .query-text, [class*="human"], [class*="user-query"]'
    );
    const aiEls = document.querySelectorAll(
      '[class*="AnswerBody"], [class*="answer-body"], .prose:not([id^="ctxk-"] .prose), [class*="Answer"], [class*="response-body"]'
    );
    if (userEls.length > 0 && aiEls.length > 0) {
      log(`Perplexity: ${userEls.length} user + ${aiEls.length} AI`);
      return mergeSortByDOMOrder(userEls, aiEls, 'You', 'Perplexity');
    }

    // Structural fallback
    if (userEls.length > 0) {
      log('Perplexity: user messages found but no AI — trying structural walk...');
      const structResult = extractByStructuralWalk(userEls, 'Perplexity');
      if (structResult.length > 0) return structResult;
    }

    log('Perplexity strategies failed');
    return [];
  }

  // --- DEEPSEEK ---
  function extractDeepSeek() {
    log('Trying DeepSeek extraction...');

    // Strategy A: Known DeepSeek selectors
    const userEls = document.querySelectorAll(
      '[class*="user-message"], [data-role="user"]'
    );
    const aiEls = document.querySelectorAll(
      '[class*="assistant-message"], [data-role="assistant"], [class*="ds-markdown"]'
    );
    if (userEls.length > 0 && aiEls.length > 0) {
      log(`DeepSeek A: ${userEls.length} user + ${aiEls.length} AI`);
      return mergeSortByDOMOrder(userEls, aiEls, 'You', 'DeepSeek');
    }

    // Strategy B: generic message items
    const msgEls = document.querySelectorAll('[class*="message-item"], [class*="chat-message"], [class*="ChatMessage"]');
    if (msgEls.length > 0) {
      log(`DeepSeek B (message items): ${msgEls.length} messages`);
      return [...msgEls].map((el, i) => ({
        role: i % 2 === 0 ? 'You' : 'DeepSeek',
        content: clean(el.innerText),
      })).filter(m => m.content.length > 2);
    }

    // Structural fallback
    if (userEls.length > 0) {
      log('DeepSeek: user messages found but no AI — trying structural walk...');
      const structResult = extractByStructuralWalk(userEls, 'DeepSeek');
      if (structResult.length > 0) return structResult;
    }

    log('DeepSeek strategies failed');
    return [];
  }

  function errorMsg(platform) {
    // Include debug info to help users troubleshoot
    const rootEl = document.getElementById('root') || document.querySelector('main');
    const childCount = rootEl ? rootEl.querySelectorAll('*').length : 0;
    const bodyText = clean(document.body.innerText || '');
    const hasText = bodyText.length > 100;

    log('ERROR: Extraction failed. Debug info:');
    log(`  - DOM elements inside #root: ${childCount}`);
    log(`  - Body has substantial text: ${hasText} (${bodyText.length} chars)`);
    log(`  - URL: ${window.location.href}`);

    return [{
      role: '⚠️ Note',
      content: `Could not auto-read messages from ${platform}. This can happen if:\n• The page hasn't fully loaded yet\n• You're on a blank new chat (no messages yet)\n• The site recently updated its HTML structure\n\nTroubleshooting:\n1. Make sure you have at least one message exchange in the chat\n2. Scroll through the entire conversation so all messages load\n3. Wait a few seconds for the page to fully render, then try again\n4. Try the "Manual Capture" tab — select text on the page and capture it\n5. Open DevTools (F12) → Console tab and look for "[CtxKeeper]" logs for details`,
    }];
  }

  // ===================================================================
  // 3. CONTEXT FORMATTING
  // Turns the raw array of {role, content} into a paste-ready text block
  // with structured User:/AI: pairs and an auto-generated summary.
  // ===================================================================

  // Auto-generate a conversation summary from the extracted messages.
  // This runs locally — no API calls, just text heuristics.
  function generateSummary(messages) {
    const meta = PLATFORM_META[PLATFORM];
    const userMsgs = messages.filter(m => m.role === 'You');
    const aiMsgs = messages.filter(m => m.role !== 'You' && !m.role.includes('⚠️'));

    const lines = [];
    lines.push(`Platform: ${meta.label} | ${userMsgs.length} user messages, ${aiMsgs.length} ${meta.aiName} responses`);

    // Extract topic from first user message
    if (userMsgs.length > 0) {
      const firstMsg = userMsgs[0].content;
      const sentences = firstMsg.split(/[.!?\n]/).filter(s => s.trim().length > 10);
      const topicLine = sentences[0]?.trim();
      if (topicLine) {
        lines.push(`Initial topic: ${topicLine.slice(0, 200)}`);
      }
    }

    // Scan AI responses for key decisions/recommendations
    const decisionKeywords = [
      'decided', 'recommend', 'solution', 'approach', 'implement',
      'built', 'created', 'chose', 'using', 'should', 'best',
      'conclusion', 'summary', 'result', 'fixed', 'resolved'
    ];
    const keyDecisions = [];
    for (const msg of aiMsgs) {
      const sentences = msg.content.split(/[.!?\n]/).filter(s => s.trim().length > 15);
      for (const sentence of sentences) {
        const lower = sentence.toLowerCase();
        if (decisionKeywords.some(kw => lower.includes(kw)) && keyDecisions.length < 3) {
          const trimmed = sentence.trim().slice(0, 150);
          if (!keyDecisions.some(d => d.includes(trimmed.slice(0, 40)))) {
            keyDecisions.push(trimmed);
          }
        }
      }
    }
    if (keyDecisions.length > 0) {
      lines.push('Key points discussed:');
      keyDecisions.forEach(d => lines.push(`  - ${d}`));
    }

    // Note latest user request
    if (userMsgs.length > 1) {
      const lastMsg = userMsgs[userMsgs.length - 1].content;
      const lastSentences = lastMsg.split(/[.!?\n]/).filter(s => s.trim().length > 10);
      const lastTopic = lastSentences[0]?.trim();
      if (lastTopic) {
        lines.push(`Latest user request: ${lastTopic.slice(0, 200)}`);
      }
    }

    return lines.join('\n');
  }

  function buildFullContext(messages) {
    const meta = PLATFORM_META[PLATFORM];
    const date = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    const line = '─'.repeat(52);
    const summary = generateSummary(messages);

    const header = [
      '📋 CONVERSATION CONTEXT',
      `Source: ${meta.label}  |  Date: ${date}  |  Messages: ${messages.length}`,
      line,
      '',
      'CONVERSATION SUMMARY:',
      summary,
      '',
      line,
      '',
      'FULL HISTORY:',
      '',
    ].join('\n');

    const body = messages.map(m => {
      const label = m.role === 'You' ? 'User' : m.role;
      return `${label}: ${m.content}`;
    }).join('\n\n');

    const footer = [
      '',
      '',
      line,
      '📌 INSTRUCTION:',
      `You are continuing a conversation originally held on ${meta.label}.`,
      'Read the conversation summary and full history above carefully.',
      'Continue helping the user as if you were already part of this',
      'conversation from the start.',
      line,
    ].join('\n');

    return header + body + footer;
  }

  // Smart Summary: keeps first 2 + last 3 messages if conversation is long.
  // Useful when the full context would exceed the token limit of a new chat.
  function buildSmartSummary(messages) {
    const meta = PLATFORM_META[PLATFORM];
    const date = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    const line = '─'.repeat(52);
    const summary = generateSummary(messages);

    let display = messages;
    let trimNote = '';

    if (messages.length > 6) {
      const first2 = messages.slice(0, 2);
      const last3 = messages.slice(-3);
      const skipped = messages.length - 5;
      trimNote = `\n[... ${skipped} middle messages trimmed to save space ...]\n`;
      display = [...first2, ...last3];
    }

    const header = [
      '📋 SMART SUMMARY CONTEXT',
      `Source: ${meta.label}  |  Date: ${date}  |  Total: ${messages.length} msgs`,
      '(Key messages only — first 2 + last 3)',
      line,
      '',
      'CONVERSATION SUMMARY:',
      summary,
      '',
      line,
      '',
      'KEY HISTORY:',
      '',
    ].join('\n');

    const body = display.map((m, i) => {
      const label = m.role === 'You' ? 'User' : m.role;
      const content = m.content.length > 400
        ? m.content.slice(0, 400) + '\n[... truncated ...]'
        : m.content;
      return (i === 2 && trimNote ? trimNote + '\n' : '') + `${label}: ${content}`;
    }).join('\n\n');

    const footer = [
      '',
      '',
      line,
      '📌 INSTRUCTION:',
      `Continuing a conversation from ${meta.label}. Read the summary and`,
      'key history above, then pick up exactly where the user left off.',
      line,
    ].join('\n');

    return header + body + footer;
  }

  // ===================================================================
  // 4. UI — Floating Button + Modal
  // We add HTML elements directly to the page's <body>.
  // All our class/id names are prefixed with "ctxk-" to avoid
  // accidentally colliding with the AI site's own CSS classes.
  // ===================================================================

  let isModalOpen = false;

  // --- Floating Button ---
  function injectButton() {
    if (document.getElementById('ctxk-btn')) return; // already injected

    const btn = document.createElement('button');
    btn.id = 'ctxk-btn';
    btn.setAttribute('aria-label', 'Context Keeper: Copy conversation context');
    btn.innerHTML = `<span class="ctxk-btn-icon">📋</span><span class="ctxk-btn-text">Copy Context</span>`;
    btn.addEventListener('click', onButtonClick);
    document.body.appendChild(btn);
  }

  function onButtonClick() {
    if (isModalOpen) {
      closeModal();
      return;
    }
    const messages = extractMessages();
    if (messages.length === 0) {
      showToast('No messages found yet — start a conversation first!', 'warn');
      return;
    }
    openModal(messages);
  }

  // --- Modal ---
  function openModal(messages) {
    isModalOpen = true;

    const fullText = buildFullContext(messages);
    const smartText = buildSmartSummary(messages);
    const meta = PLATFORM_META[PLATFORM];

    const overlay = document.createElement('div');
    overlay.id = 'ctxk-overlay';
    overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(); });

    overlay.innerHTML = `
      <div id="ctxk-modal" role="dialog" aria-modal="true" aria-label="Context Keeper">

        <!-- Header -->
        <div class="ctxk-header">
          <div class="ctxk-title">
            <span class="ctxk-logo">📋</span>
            <span>Context Keeper</span>
          </div>
          <button class="ctxk-close" id="ctxk-close-btn" aria-label="Close">✕</button>
        </div>

        <!-- Badges -->
        <div class="ctxk-badges">
          <span class="ctxk-badge ctxk-badge-platform">${meta.emoji} ${meta.label}</span>
          <span class="ctxk-badge ctxk-badge-count">🗨️ ${messages.length} messages</span>
          <span class="ctxk-badge ctxk-badge-safe">🔒 100% Local</span>
        </div>

        <!-- Tabs -->
        <div class="ctxk-tabs" role="tablist">
          <button class="ctxk-tab ctxk-tab-active" data-tab="full" role="tab" aria-selected="true">
            Full Context
          </button>
          <button class="ctxk-tab" data-tab="smart" role="tab" aria-selected="false">
            Smart Summary <span class="ctxk-tab-hint">(shorter)</span>
          </button>
          <button class="ctxk-tab" data-tab="manual" role="tab" aria-selected="false">
            Manual Capture <span class="ctxk-tab-hint">(fallback)</span>
          </button>
        </div>

        <!-- Text panels -->
        <div class="ctxk-panels">
          <div class="ctxk-panel" id="ctxk-panel-full">
            <textarea class="ctxk-textarea" id="ctxk-text-full" readonly spellcheck="false">${escHtml(fullText)}</textarea>
          </div>
          <div class="ctxk-panel ctxk-panel-hidden" id="ctxk-panel-smart">
            <textarea class="ctxk-textarea" id="ctxk-text-smart" readonly spellcheck="false">${escHtml(smartText)}</textarea>
          </div>
          <div class="ctxk-panel ctxk-panel-hidden" id="ctxk-panel-manual">
            <div class="ctxk-manual-capture">
              <div class="ctxk-manual-hint">
                <p class="ctxk-manual-hint-text">Select text on the page, then click <strong>Capture Selection</strong> — or paste/type directly into the box below.</p>
                <button class="ctxk-btn-capture" id="ctxk-btn-capture">📌 Capture Selection</button>
              </div>
              <textarea class="ctxk-textarea ctxk-textarea-manual" id="ctxk-text-manual" spellcheck="false"
                placeholder="1. Close this modal&#10;2. Select text on the page (both your messages and AI replies)&#10;3. Re-open this modal and click 'Capture Selection'&#10;&#10;Or paste / type your conversation context here directly..."></textarea>
            </div>
          </div>
        </div>

        <!-- Footer -->
        <div class="ctxk-footer">
          <span class="ctxk-tip">💡 Paste into any AI chat to continue without re-explaining</span>
          <div class="ctxk-actions">
            <button class="ctxk-btn-secondary" id="ctxk-btn-select">Select All</button>
            <button class="ctxk-btn-primary"    id="ctxk-btn-copy">Copy to Clipboard</button>
          </div>
        </div>

      </div>
    `;

    document.body.appendChild(overlay);

    // Wire up: Close button
    document.getElementById('ctxk-close-btn').addEventListener('click', closeModal);

    // Wire up: Tab switching
    overlay.querySelectorAll('.ctxk-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        overlay.querySelectorAll('.ctxk-tab').forEach(t => {
          t.classList.remove('ctxk-tab-active');
          t.setAttribute('aria-selected', 'false');
        });
        tab.classList.add('ctxk-tab-active');
        tab.setAttribute('aria-selected', 'true');

        overlay.querySelectorAll('.ctxk-panel').forEach(p => p.classList.add('ctxk-panel-hidden'));
        document.getElementById(`ctxk-panel-${tab.dataset.tab}`).classList.remove('ctxk-panel-hidden');
      });
    });

    // Wire up: Select All
    document.getElementById('ctxk-btn-select').addEventListener('click', () => {
      const activeTextarea = overlay.querySelector('.ctxk-panel:not(.ctxk-panel-hidden) textarea');
      activeTextarea.select();
    });

    // Wire up: Copy button — tries modern clipboard API first, falls back to execCommand
    document.getElementById('ctxk-btn-copy').addEventListener('click', () => {
      const activeTab = overlay.querySelector('.ctxk-tab-active').dataset.tab;
      const activeText = document.getElementById(`ctxk-text-${activeTab}`).value;
      const copyBtn = document.getElementById('ctxk-btn-copy');

      if (!activeText.trim()) {
        showToast('Nothing to copy — add some text first.', 'warn');
        return;
      }

      const onSuccess = () => {
        copyBtn.textContent = '✅ Copied!';
        copyBtn.classList.add('ctxk-btn-copied');
        showToast('Context copied! Paste it into any AI chat.', 'success');
        setTimeout(() => {
          copyBtn.textContent = 'Copy to Clipboard';
          copyBtn.classList.remove('ctxk-btn-copied');
        }, 2500);
      };

      // Modern Clipboard API (works in most Chromium extensions)
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(activeText).then(onSuccess).catch(() => fallbackCopy(activeText, onSuccess));
      } else {
        fallbackCopy(activeText, onSuccess);
      }
    });

    // Wire up: Capture Selection button (Manual Capture tab)
    document.getElementById('ctxk-btn-capture').addEventListener('click', () => {
      const selection = window.getSelection().toString().trim();
      const manualTextarea = document.getElementById('ctxk-text-manual');

      if (selection.length > 0) {
        // Append to existing content with separator
        if (manualTextarea.value.trim().length > 0) {
          manualTextarea.value += '\n\n───\n\n' + selection;
        } else {
          manualTextarea.value = selection;
        }
        showToast(`✅ Captured ${selection.length} characters from selection`, 'success');
      } else {
        showToast('No text selected — close modal, highlight text on the page, then re-open and capture.', 'warn');
      }
    });

    // Close on Escape key
    document.addEventListener('keydown', onEscKey);
  }

  function fallbackCopy(text, onSuccess) {
    // Old-school copy: create a temporary textarea, select it, execCommand
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      onSuccess();
    } catch (err) {
      showToast('Could not copy automatically. Use "Select All" then Ctrl+C.', 'warn');
    }
    ta.remove();
  }

  function closeModal() {
    const overlay = document.getElementById('ctxk-overlay');
    if (overlay) {
      overlay.classList.add('ctxk-overlay-closing');
      setTimeout(() => overlay.remove(), 200);
    }
    document.removeEventListener('keydown', onEscKey);
    isModalOpen = false;
  }

  function onEscKey(e) {
    if (e.key === 'Escape') closeModal();
  }

  // --- Toast notification ---
  function showToast(message, type = 'info') {
    const existing = document.getElementById('ctxk-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'ctxk-toast';
    toast.className = `ctxk-toast ctxk-toast-${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => toast.classList.add('ctxk-toast-show'));
    });

    setTimeout(() => {
      toast.classList.remove('ctxk-toast-show');
      setTimeout(() => toast.remove(), 350);
    }, 3200);
  }

  // Escape HTML entities before placing text inside innerHTML
  function escHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ===================================================================
  // 5. INIT — inject the button and watch for page navigation
  // AI sites are Single-Page Apps (SPAs). When you start a new chat,
  // the URL changes but the page doesn't reload, so we re-inject.
  // ===================================================================

  function init() {
    injectButton();

    // MutationObserver watches for DOM changes.
    // If our button disappears (e.g. after navigation), re-inject it.
    const observer = new MutationObserver(() => {
      if (!document.getElementById('ctxk-btn')) {
        setTimeout(injectButton, 800); // small delay for React to re-render
      }
    });

    observer.observe(document.body, { childList: true, subtree: false });
  }

  // Start: if DOM is already ready, run immediately; else wait for it
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 1200));
  } else {
    setTimeout(init, 1200); // delay lets React fully render the page first
  }

})();
