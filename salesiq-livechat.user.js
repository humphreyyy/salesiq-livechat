// ==UserScript==
// @name         SalesIQ LiveChat
// @namespace    https://github.com/humphreyyy/salesiq-livechat
// @version      0.2.0
// @description  Usability tools for SalesIQ: Match Copilot first, adjustable panels and filtering for loaded chats.
// @author       humphreyyy
// @match        https://salesiq.zoho.eu/faceit/*
// @run-at       document-idle
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @homepageURL  https://github.com/humphreyyy/salesiq-livechat
// @supportURL   https://github.com/humphreyyy/salesiq-livechat/issues
// @updateURL    https://github.com/humphreyyy/salesiq-livechat/raw/refs/heads/main/salesiq-livechat.meta.js
// @downloadURL  https://github.com/humphreyyy/salesiq-livechat/raw/refs/heads/main/salesiq-livechat.user.js
// ==/UserScript==

(() => {
  'use strict';
  if (document.getElementById('siq-lc-tools')) return;
  const ROOT = document.documentElement;
  const IDLE_MINUTES = 5;
  const defaults = { enabled: true, filters: true, details: true, compact: false, splitBots: true, sidebarExpanded: false, fontSize: 15 };
  let saved;
  try { saved = GM_getValue('preferences', {}); } catch { saved = {}; }
  saved = saved && typeof saved === 'object' ? saved : {};
  const prefs = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key,
    typeof value === 'boolean' ? (typeof saved[key] === 'boolean' ? saved[key] : value)
      : (Number.isFinite(saved[key]) ? Math.max(13, Math.min(18, saved[key])) : value)]));
  let filter = '';
  let active = false;
  let activeTabMode = 'human';
  let switchingToBot = false;
  let closingRowInFlight = false;
  let refreshing = false;
  let lastBotCounts = { human: null, bot: null };
  let layoutAttrs = [];
  const boundSidebars = new WeakSet();

  const isBotRow = row => Boolean(
    row.querySelector('.bot-def-logo, [class*="bot-logo"], [class*="zobot"]') ||
    Array.from(row.querySelectorAll('.vis-unasign-chat[aria-label], .list-rhs-img [aria-label], img[alt], img[title]')).some(node =>
      /\bbot\b|zobot/i.test(node.getAttribute('aria-label') || node.getAttribute('alt') || node.getAttribute('title') || '')
    )
  );

  function parseTimerIdleMinutes(text, now = new Date()) {
    const clean = (text || '').trim();
    if (!clean) return null;
    let msgMinutes = null;
    const m12 = clean.match(/^(\d{1,2}):(\d{2})\s*([ap]m)$/i);
    if (m12) {
      let h = parseInt(m12[1], 10);
      const m = parseInt(m12[2], 10);
      const meridiem = m12[3].toLowerCase();
      if (h >= 1 && h <= 12 && m >= 0 && m < 60) {
        h = (h % 12) + (meridiem === 'pm' ? 12 : 0);
        msgMinutes = h * 60 + m;
      }
    } else {
      const m24 = clean.match(/^(\d{1,2}):(\d{2})$/);
      if (m24) {
        const h = parseInt(m24[1], 10);
        const m = parseInt(m24[2], 10);
        if (h >= 0 && h < 24 && m >= 0 && m < 60) msgMinutes = h * 60 + m;
      }
    }
    if (msgMinutes !== null) {
      let diff = (now.getHours() * 60 + now.getMinutes()) - msgMinutes;
      if (diff < -2) diff += 1440;
      else if (diff < 0) diff = 0;
      return diff;
    }
    const hms = clean.match(/^(\d{1,2})\s*:\s*(\d{2})\s*:\s*(\d{2})$/);
    if (hms) return parseInt(hms[1], 10) * 60 + parseInt(hms[2], 10);
    const msSpaced = clean.match(/^(\d{1,2})\s+:\s+(\d{2})$/);
    if (msSpaced) return parseInt(msSpaced[1], 10);
    if (/^(?:yesterday|\d{1,2}\s+[a-z]{3}|[a-z]{3}\s+\d{1,2}|\d{1,4}[/-]\d{1,2}[/-]\d{1,4})$/i.test(clean)) return 1440;
    return null;
  }

  function getRowIdleMinutes(row, now = new Date()) {
    const timers = row.querySelectorAll('.msg-timer');
    let fallback = null;
    for (const timer of timers) {
      const text = timer.textContent.trim();
      const parsed = parseTimerIdleMinutes(text, now);
      if (parsed === null) continue;
      if (/^\d{1,2}:\d{2}(?:\s*[ap]m)?$/i.test(text)) return parsed;
      if (fallback === null) fallback = parsed;
    }
    return fallback;
  }

  function formatIdleLabel(minutes) {
    if (minutes >= 1440) return 'Idle 1d+';
    if (minutes >= 60) return `Idle ${Math.floor(minutes / 60)}h+`;
    return `Idle ${minutes}m`;
  }

  function rowSearchText(row) {
    const desc = row.querySelector('.module-list-desc');
    if (desc) return desc.textContent;
    let out = '';
    for (const child of row.childNodes) {
      if (child.nodeType === 1 && child.hasAttribute('data-siq-lc-own')) continue;
      out += child.textContent || '';
    }
    return out;
  }

  function isActiveChatListView(lhs) {
    const role = lhs && lhs.selectedLhsRole;
    if (role) return role === 'dept-active' || role === 'dept-active5' || role === 'my-active';
    const sel = document.querySelector('#content .chat-sidebar .sidebar-lst-item.sel');
    if (sel) {
      const attr = sel.getAttribute('data-siq-lc-lhs');
      if (attr) return attr === 'dept-active' || attr === 'dept-active5' || attr === 'my-active';
      return /^(?:active\s+chats|my\s+active)\b/i.test(sel.textContent.trim());
    }
    const title = document.querySelector('#content .col1 .user-head .elips');
    return Boolean(title && /^(?:active\s+chats|my\s+active|bot\s+chats)\b/i.test(title.textContent.trim()));
  }

  function setOwnHidden(id, hidden) {
    const el = document.getElementById(id);
    if (el && el.hidden !== hidden) el.hidden = hidden;
  }

  let navListenersBound = false;

  function arrangeLeftNav(enabled) {
    const nav = document.getElementById('siq-left-nav');
    if (!nav) return;
    let btn = document.getElementById('siq-lc-nav-toggle');
    if (!enabled) {
      ROOT.classList.remove('siq-lc-nav-open');
      if (btn) btn.hidden = true;
      return;
    }
    if (!navListenersBound) {
      navListenersBound = true;
      document.addEventListener('click', event => {
        if (!ROOT.classList.contains('siq-lc-nav-open')) return;
        const navEl = document.getElementById('siq-left-nav');
        const toggleEl = document.getElementById('siq-lc-nav-toggle');
        const inNav = Boolean(navEl && navEl.contains(event.target));
        const inToggle = Boolean(toggleEl && toggleEl.contains(event.target));
        if ((inNav && event.target.closest('.siq-lhsnav-item')) || (!inNav && !inToggle)) {
          ROOT.classList.remove('siq-lc-nav-open');
          arrangeLeftNav(active && prefs.enabled);
        }
      });
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && ROOT.classList.contains('siq-lc-nav-open')) {
          ROOT.classList.remove('siq-lc-nav-open');
          arrangeLeftNav(active && prefs.enabled);
        }
      });
    }
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'siq-lc-nav-toggle';
      btn.type = 'button';
      btn.setAttribute('data-siq-lc-own', '1');
      btn.innerHTML = '<span class="siq-lc-nav-ico" aria-hidden="true"></span><span class="siq-lc-nav-lbl"></span>';
      btn.addEventListener('click', () => {
        ROOT.classList.toggle('siq-lc-nav-open');
        arrangeLeftNav(active && prefs.enabled);
      });
      document.body.append(btn);
    }
    const open = ROOT.classList.contains('siq-lc-nav-open');
    btn.hidden = false;
    btn.setAttribute('aria-expanded', String(open));
    btn.title = open ? 'Close navigation' : 'Open navigation';
    const ico = btn.firstElementChild;
    const lbl = btn.lastElementChild;
    if (ico.textContent !== (open ? '✕' : '☰')) ico.textContent = open ? '✕' : '☰';
    if (lbl.textContent !== 'Menu') lbl.textContent = 'Menu';
  }

  function findCloseImmediately() {
    const roots = document.querySelectorAll('#chatarea .endsession-drpdwn, [data-zsqa="dropdown"]');
    const pool = roots.length ? roots : [document.body];
    for (const root of pool) {
      for (const el of root.querySelectorAll('.option-item, [role="menuitem"], [role="option"], [role="button"], button, li, span[data-zsqa="title"]')) {
        if (el.closest('#siq-lc-tools, [data-siq-lc-own]')) continue;
        if (/^close\s+immediately$/i.test(el.textContent.trim())) {
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) return el.querySelector('.option-item') || el.closest('.option-item, [role="menuitem"]') || el;
        }
      }
    }
    return null;
  }

  function triggerQuickClose(endBtn) {
    if (!endBtn || endBtn.getAttribute('aria-disabled') === 'true') return;
    const alreadyOpen = findCloseImmediately();
    if (alreadyOpen) {
      alreadyOpen.click();
      return;
    }
    ROOT.classList.add('siq-lc-quick-closing');
    let done = false;
    let observer;
    let timer;
    const finish = item => {
      if (done) return;
      done = true;
      if (observer) observer.disconnect();
      clearTimeout(timer);
      if (item) item.click();
      ROOT.classList.remove('siq-lc-quick-closing');
    };
    const scan = () => {
      const item = findCloseImmediately();
      if (item) finish(item);
      else if (!done) requestAnimationFrame(() => { if (!done) { const late = findCloseImmediately(); if (late) finish(late); } });
    };
    observer = new MutationObserver(scan);
    observer.observe(document.body, { childList: true, subtree: true });
    timer = setTimeout(() => finish(null), 1500);
    endBtn.click();
    scan();
  }

  function arrangeQuickClose(enabled) {
    const endBtn = document.querySelector('#chatarea .comp_btnmain .chat-endbtn');
    let btn = document.getElementById('siq-lc-quick-close');
    if (!enabled || !endBtn || !endBtn.querySelector('.fsiq-darrow')) {
      if (btn) btn.hidden = true;
      return;
    }
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'siq-lc-quick-close';
      btn.type = 'button';
      btn.setAttribute('data-siq-lc-own', '1');
      btn.textContent = 'Close';
      btn.addEventListener('click', () => triggerQuickClose(document.querySelector('#chatarea .comp_btnmain .chat-endbtn')));
    }
    if (btn.nextElementSibling !== endBtn) endBtn.before(btn);
    btn.hidden = false;
    const disabled = endBtn.getAttribute('aria-disabled') === 'true';
    if (btn.disabled !== disabled) btn.disabled = disabled;
    if (btn.title !== 'Close immediately (1 click)') btn.title = 'Close immediately (1 click)';
    if (endBtn.title !== 'More close options (timer)') endBtn.title = 'More close options (timer)';
  }

  function findChatAreaCloseTrigger() {
    const endBtn = document.querySelector('#chatarea .comp_btnmain .chat-endbtn');
    if (endBtn && endBtn.getAttribute('aria-disabled') !== 'true') {
      const rect = endBtn.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return { kind: endBtn.querySelector('.fsiq-darrow') ? 'dropdown' : 'direct', el: endBtn };
      }
    }
    const chatArea = document.getElementById('chatarea');
    if (!chatArea) return null;
    for (const el of chatArea.querySelectorAll('button, [role="button"]')) {
      if (el.closest('[data-siq-lc-own], .msg') || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      if (!/^(?:end\s+chat|close\s+chat|close\s+immediately)$/i.test(el.textContent.trim())) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return { kind: 'direct', el };
    }
    return null;
  }

  function isRowLoadedInChatArea(row, chatId, visitId) {
    const activeLink = row.querySelector('a.module-list-desc');
    if (!row.classList.contains('sel') && !(activeLink && activeLink.classList.contains('router-link-exact-active'))) return false;
    if (chatId && /\/(?:allchats|mychats)\/[^/]+/i.test(location.pathname) && !location.pathname.endsWith(`/${chatId}`)) return false;
    if (visitId) {
      const header = document.querySelector('#chatarea .chat-header, #chatarea .visit-id');
      if (header && /#\d+/.test(header.textContent) && !header.textContent.includes(visitId)) return false;
    }
    return true;
  }

  function closeRowFromList(row, btn) {
    if (closingRowInFlight || !row || !btn || btn.dataset.closing === '1') return;
    const link = row.querySelector('a.module-list-desc');
    const hrefMatch = link && (link.getAttribute('href') || '').match(/\/([^/?#]+)$/);
    const chatId = row.id || (hrefMatch ? hrefMatch[1] : '');
    const visitEl = row.querySelector('.visit-id');
    const visitId = visitEl ? visitEl.textContent.trim() : '';
    closingRowInFlight = true;
    btn.dataset.closing = '1';
    btn.disabled = true;
    btn.textContent = 'Closing…';

    const resetBtn = () => {
      closingRowInFlight = false;
      delete btn.dataset.closing;
      btn.disabled = false;
      btn.textContent = '× Close';
    };
    const fireClose = trigger => {
      closingRowInFlight = false;
      if (trigger.kind === 'dropdown') triggerQuickClose(trigger.el);
      else trigger.el.click();
      setTimeout(resetBtn, 900);
    };

    if (isRowLoadedInChatArea(row, chatId, visitId)) {
      const trigger = findChatAreaCloseTrigger();
      if (trigger) fireClose(trigger); else resetBtn();
      return;
    }

    let settled = false;
    let observer;
    let poller;
    let timeout;
    const cleanup = () => {
      if (observer) observer.disconnect();
      clearInterval(poller);
      clearTimeout(timeout);
    };
    const tryComplete = () => {
      if (settled) return;
      if (!isRowLoadedInChatArea(row, chatId, visitId) || !findChatAreaCloseTrigger()) return;
      settled = true;
      cleanup();
      requestAnimationFrame(() => {
        const ready = isRowLoadedInChatArea(row, chatId, visitId) ? findChatAreaCloseTrigger() : null;
        if (ready) fireClose(ready); else resetBtn();
      });
    };
    observer = new MutationObserver(tryComplete);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    poller = setInterval(tryComplete, 100);
    timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resetBtn();
    }, 3500);
    (link || row).click();
  }

  function syncIdleRow(row, isIdle, idleMinutes) {
    row.toggleAttribute('data-siq-lc-idle', isIdle);
    let overlay = row.querySelector(':scope > .siq-lc-idle-overlay');
    if (!isIdle) {
      if (overlay && !overlay.hidden) overlay.hidden = true;
      return;
    }
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'siq-lc-idle-overlay';
      overlay.setAttribute('data-siq-lc-own', '1');
      overlay.innerHTML = '<span class="siq-lc-idle-badge"></span><button type="button" class="siq-lc-idle-close">× Close</button>';
      const closeBtn = overlay.querySelector('.siq-lc-idle-close');
      closeBtn.addEventListener('mousedown', event => event.stopPropagation());
      closeBtn.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        closeRowFromList(row, closeBtn);
      });
      row.append(overlay);
    }
    overlay.hidden = false;
    const badge = overlay.querySelector('.siq-lc-idle-badge');
    const closeBtn = overlay.querySelector('.siq-lc-idle-close');
    const label = formatIdleLabel(idleMinutes);
    if (badge && badge.textContent !== label) badge.textContent = label;
    if (closeBtn) {
      if (closeBtn.title !== 'Close idle chat immediately') closeBtn.title = 'Close idle chat immediately';
      if (closeBtn.getAttribute('aria-label') !== 'Close idle chat immediately') closeBtn.setAttribute('aria-label', 'Close idle chat immediately');
    }
  }

  function arrangeViewSwitch(enabled) {
    const sw = document.querySelector('.lhs-switch');
    if (!enabled || !sw) return;
    const other = sw.querySelector('em:not(.sel)');
    if (other) {
      const label = other.classList.contains('fsiq-list') ? 'Switch to list view' : 'Switch to chat view';
      if (other.getAttribute('title') !== label) {
        other.setAttribute('title', label);
        other.setAttribute('aria-label', label);
      }
    }
  }

  function ensureBotItem(container, anchor) {
    let item = document.getElementById('siq-lc-bot-item');
    if (!item) {
      item = document.createElement('div');
      item.id = 'siq-lc-bot-item';
      item.className = 'sidebar-lst-item flexC justifySB font13 clr6';
      item.setAttribute('data-siq-lc-own', '1');
      item.setAttribute('role', 'button');
      item.tabIndex = 0;
      item.innerHTML = '<span class="fshrink elips sidebar-title">Bot chats</span><span class="siq-link" id="siq-lc-bot-count">·</span>';
      const activate = () => {
        activeTabMode = 'bot';
        const nativeActive = document.querySelector('#content .chat-sidebar [data-siq-lc-lhs="dept-active"]');
        if (nativeActive && !nativeActive.classList.contains('sel')) {
          switchingToBot = true;
          try { nativeActive.click(); } finally { switchingToBot = false; }
        }
        refresh();
      };
      item.addEventListener('click', activate);
      item.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(); }
      });
    }
    if (item.parentElement !== container) {
      if (anchor && anchor.parentElement === container) anchor.after(item); else container.append(item);
    }
    return item;
  }

  function classifySidebarChild(child) {
    if (child.classList.contains('sidebar-lst-item')) {
      const text = child.textContent.trim();
      if (/^active\s+chats\s*>/i.test(text)) return 'dept-active5';
      if (/^active\s+chats\b/i.test(text)) return 'dept-active';
      if (/^chats\s+in\s+queue\b/i.test(text)) return 'dept-queue';
      if (/^missed\s+chats\b/i.test(text)) return 'dept-missed';
      if (/^closed\s+chats\b/i.test(text)) return 'dept-closed';
      if (/^my\s+active\b/i.test(text)) return 'my-active';
      if (/^my\s+missed\b/i.test(text)) return 'my-missed';
      if (/^my\s+closed\b/i.test(text)) return 'my-closed';
      if (/^(?:reopened\s+chats|monitored\s+chats|all\s+feedback|my\s+feedback)\b/i.test(text)) return 'hide';
      if (child.querySelector('.opr-name, .limit-info')) return 'dept-operators-row';
      return null;
    }
    const labelNode = child.querySelector('.text-transU') || (child.classList.contains('text-transU') ? child : null);
    if (labelNode) {
      const label = labelNode.textContent.trim();
      if (/^department\s+chats\b/i.test(label)) return 'dept-hdr';
      if (/^my\s+chats\b/i.test(label)) return 'my-hdr';
      if (/^feedback\b/i.test(label)) return 'hide';
      if (/^operators\b/i.test(label)) return 'dept-operators';
    }
    if (child.querySelector('.header') && /\boperators\b/i.test(child.querySelector('.header').textContent)) return 'dept-operators';
    return null;
  }

  function ensureRailToggle(container) {
    let btn = document.getElementById('siq-lc-rail-toggle');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'siq-lc-rail-toggle';
      btn.type = 'button';
      btn.setAttribute('data-siq-lc-own', '1');
      btn.innerHTML = '<span class="siq-lc-rail-ico" aria-hidden="true"></span><span class="siq-lc-rail-lbl">Sidebar</span>';
      btn.addEventListener('click', () => {
        prefs.sidebarExpanded = !prefs.sidebarExpanded;
        persist();
        refresh();
      });
    }
    if (btn.parentElement !== container) container.prepend(btn);
    const expanded = Boolean(prefs.sidebarExpanded);
    btn.hidden = false;
    btn.setAttribute('aria-expanded', String(expanded));
    btn.title = expanded ? 'Collapse to icon bar' : 'Expand sidebar';
    const ico = btn.firstElementChild;
    if (ico.textContent !== (expanded ? '«' : '»')) ico.textContent = expanded ? '«' : '»';
    return btn;
  }

  let opsListenersBound = false;

  function ensureOpsButton(container, opsBox) {
    if (!opsListenersBound) {
      opsListenersBound = true;
      document.addEventListener('click', event => {
        if (!ROOT.classList.contains('siq-lc-ops-open')) return;
        const box = document.querySelector('#content .chat-sidebar [data-siq-lc-lhs="dept-operators"]');
        const btn = document.getElementById('siq-lc-ops-btn');
        if ((!box || !box.contains(event.target)) && (!btn || !btn.contains(event.target))) {
          ROOT.classList.remove('siq-lc-ops-open');
          const opsBtn = document.getElementById('siq-lc-ops-btn');
          if (opsBtn) opsBtn.setAttribute('aria-expanded', 'false');
        }
      });
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && ROOT.classList.contains('siq-lc-ops-open')) {
          ROOT.classList.remove('siq-lc-ops-open');
          const opsBtn = document.getElementById('siq-lc-ops-btn');
          if (opsBtn) opsBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }
    let btn = document.getElementById('siq-lc-ops-btn');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'siq-lc-ops-btn';
      btn.type = 'button';
      btn.className = 'sidebar-lst-item flexC justifySB font13 clr6';
      btn.setAttribute('data-siq-lc-own', '1');
      btn.setAttribute('data-siq-lc-lhs', 'dept-ops-trigger');
      btn.innerHTML = '<span class="fshrink elips sidebar-title">Operators</span><span class="siq-link" id="siq-lc-ops-count">0</span>';
      btn.addEventListener('click', () => {
        const open = ROOT.classList.toggle('siq-lc-ops-open');
        btn.setAttribute('aria-expanded', String(open));
      });
    }
    if (btn.parentElement !== container) container.append(btn);
    btn.hidden = false;
    btn.setAttribute('aria-expanded', String(ROOT.classList.contains('siq-lc-ops-open')));
    let count = 0;
    if (opsBox && !opsBox.querySelector('[data-zsqa="empty_module"]') && !/no operators available/i.test(opsBox.textContent)) {
      count = opsBox.querySelectorAll('.opr-name').length || (opsBox.textContent.match(/\d+\s*\/\s*\d+/g) || []).length;
    }
    const countEl = document.getElementById('siq-lc-ops-count');
    if (countEl && countEl.textContent !== String(count)) countEl.textContent = String(count);
    const tip = `Operators (${count})`;
    if (btn.getAttribute('title') !== tip) btn.setAttribute('title', tip);
    return btn;
  }

  function arrangeLeftSidebar(enabled, next) {
    const chatSidebar = document.querySelector('#content .chat-sidebar');
    if (!enabled || !chatSidebar) {
      ROOT.classList.remove('siq-lc-ops-open');
      setOwnHidden('siq-lc-bot-item', true);
      setOwnHidden('siq-lc-rail-toggle', true);
      setOwnHidden('siq-lc-ops-btn', true);
      return null;
    }
    if (!boundSidebars.has(chatSidebar)) {
      boundSidebars.add(chatSidebar);
      chatSidebar.addEventListener('click', event => {
        if (switchingToBot) return;
        const clicked = event.target.closest('.sidebar-lst-item');
        if (clicked && !clicked.hasAttribute('data-siq-lc-own')) {
          activeTabMode = 'human';
          setTimeout(refresh, 0);
          setTimeout(refresh, 120);
        }
      });
    }
    const firstItem = chatSidebar.querySelector('.sidebar-lst-item:not([data-siq-lc-own])');
    const container = firstItem && firstItem.parentElement;
    if (!container) return null;
    next.push([container, 'data-siq-lc-lhs-list', '1']);
    ensureRailToggle(container);
    const tipLabels = {
      'dept-queue': 'Chats in queue',
      'dept-active': 'Active chats (Humans)',
      'dept-active5': 'Active chats > 5 mins',
      'dept-missed': 'Missed chats',
      'dept-closed': 'Closed chats',
      'my-active': 'My active',
      'my-missed': 'My missed',
      'my-closed': 'My closed'
    };
    let activeNativeItem = null;
    let opsBox = null;
    let selectedLhsRole = null;
    for (const child of Array.from(container.children)) {
      if (child.hasAttribute('data-siq-lc-own')) continue;
      const role = classifySidebarChild(child);
      if (!role) continue;
      next.push([child, 'data-siq-lc-lhs', role]);
      if (child.classList.contains('sel')) selectedLhsRole = role;
      if (role === 'dept-active') activeNativeItem = child;
      if (role === 'dept-operators') opsBox = child;
      if (role === 'dept-queue') {
        const badge = child.querySelector('.siq-link');
        const qCount = badge ? parseInt(badge.textContent.replace(/[^\d]/g, ''), 10) : 0;
        if (qCount > 0) next.push([child, 'data-siq-lc-has-queue', '1']);
      }
      if (tipLabels[role]) {
        const badge = child.querySelector('.siq-link');
        const rawCount = badge ? badge.textContent.trim() : '';
        const tip = rawCount && role !== 'dept-active5' ? `${tipLabels[role]} (${rawCount})` : tipLabels[role];
        if (child.getAttribute('title') !== tip) child.setAttribute('title', tip);
      }
    }
    if (opsBox) ensureOpsButton(container, opsBox); else setOwnHidden('siq-lc-ops-btn', true);
    if (prefs.splitBots && activeNativeItem) {
      const botItem = ensureBotItem(container, activeNativeItem);
      botItem.hidden = false;
      next.push([botItem, 'data-siq-lc-lhs', 'dept-bots']);
      return { activeNativeItem, botItem, selectedLhsRole };
    }
    setOwnHidden('siq-lc-bot-item', true);
    return { activeNativeItem, botItem: null, selectedLhsRole };
  }

  function syncModeUI(showSplit, humanCount, botCount, activeNativeItem) {
    const head = document.querySelector('#content .col1 .user-head');
    let bar = document.getElementById('siq-lc-split-bar');
    if (showSplit && head) {
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'siq-lc-split-bar';
        bar.setAttribute('data-siq-lc-own', '1');
        bar.setAttribute('role', 'tablist');
        bar.innerHTML = '<button type="button" role="tab" data-mode="human"><span>Humans</span><span class="siq-lc-tab-count"></span></button><button type="button" role="tab" data-mode="bot"><span>Bots</span><span class="siq-lc-tab-count"></span></button>';
        bar.addEventListener('click', event => {
          const btn = event.target.closest('button[data-mode]');
          if (!btn) return;
          activeTabMode = btn.getAttribute('data-mode');
          refresh();
        });
        head.after(bar);
      } else if (bar.previousElementSibling !== head) {
        head.after(bar);
      }
      bar.hidden = false;
      for (const btn of bar.querySelectorAll('button[data-mode]')) {
        const mode = btn.getAttribute('data-mode');
        const selected = mode === activeTabMode;
        btn.setAttribute('aria-selected', String(selected));
        const countSpan = btn.querySelector('.siq-lc-tab-count');
        const nextVal = String(mode === 'bot' ? botCount : humanCount);
        if (countSpan && countSpan.textContent !== nextVal) countSpan.textContent = nextVal;
      }
    } else if (bar) {
      bar.hidden = true;
    }

    const list = document.getElementById('chat-list');
    let hint = document.getElementById('siq-lc-empty-hint');
    const emptyVisible = showSplit && (activeTabMode === 'bot' ? botCount === 0 && humanCount > 0 : humanCount === 0 && botCount > 0);
    if (emptyVisible && list) {
      if (!hint) {
        hint = document.createElement('div');
        hint.id = 'siq-lc-empty-hint';
        hint.setAttribute('data-siq-lc-own', '1');
        hint.innerHTML = '<p class="siq-lc-empty-msg"></p><button type="button" class="siq-lc-empty-btn"></button>';
        hint.querySelector('button').addEventListener('click', () => {
          activeTabMode = activeTabMode === 'bot' ? 'human' : 'bot';
          if (activeTabMode === 'human' && activeNativeItem && !activeNativeItem.classList.contains('sel')) activeNativeItem.click();
          refresh();
        });
        list.prepend(hint);
      }
      hint.hidden = false;
      const msg = activeTabMode === 'bot' ? 'No active bot chats loaded.' : 'No active human chats loaded.';
      const btnText = activeTabMode === 'bot'
        ? `Show ${humanCount} human chat${humanCount === 1 ? '' : 's'} →`
        : `Show ${botCount} bot chat${botCount === 1 ? '' : 's'} →`;
      const msgEl = hint.firstElementChild;
      const btnEl = hint.lastElementChild;
      if (msgEl.textContent !== msg) msgEl.textContent = msg;
      if (btnEl.textContent !== btnText) btnEl.textContent = btnText;
    } else if (hint) {
      hint.hidden = true;
    }
  }

  function arrangeSidebar(enabled, next) {
    const sidebar = document.getElementById('relinfo');
    const card = enabled && sidebar && Array.from(sidebar.querySelectorAll('.wid-card-wrap')).find(widget => {
      const header = widget.querySelector(':scope > .wid-card-hdr') || widget.querySelector('.wid-card-hdr');
      return header && /\bmatch\s+copilot\b/i.test(header.textContent);
    });
    const body = card && card.closest('.relinfo-data-body');
    if (body) {
      const wrappers = [];
      for (let parent = card.parentElement; parent && parent !== body; parent = parent.parentElement) wrappers.push(parent);
      if (wrappers.every(parent => /^(DIV|SECTION)$/.test(parent.tagName))) {
        next.push([body, 'data-siq-lc-sidebar-stack', ''], [card, 'data-siq-lc-match-copilot', '']);
        for (const wrapper of wrappers) next.push([wrapper, 'data-siq-lc-sidebar-contents', '']);
      }
    }
    const profile = enabled && sidebar && sidebar.querySelector('.wid-prof-card');
    if (profile) {
      const blocks = Array.from(profile.querySelectorAll(':scope > .prof-usr-from'));
      if (blocks.length >= 2) {
        const metaLabels = /^(?:type|source|ip address|chat initiated page|current page|lead score|opportunity)$/i;
        const metaBlock = blocks.find(block => {
          const hits = Array.from(block.querySelectorAll('.tbcel')).filter(cell => metaLabels.test(cell.textContent.trim()));
          return hits.length >= 2;
        });
        if (metaBlock) next.push([profile, 'data-siq-lc-profile-stack', ''], [metaBlock, 'data-siq-lc-profile-meta', '']);
      }
    }
  }

  function commitLayoutAttrs(next) {
    // Apply layout state via data attributes so Vue :class updates cannot strip them, without moving DOM nodes.
    for (const [element, attr] of layoutAttrs) {
      if (!next.some(([node, nextAttr]) => node === element && nextAttr === attr)) element.removeAttribute(attr);
    }
    for (const [element, attr, value = ''] of next) {
      if (element.getAttribute(attr) !== value) element.setAttribute(attr, value);
    }
    layoutAttrs = next;
  }

  const iconMask = (sel, path) => {
    const svg = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>${path}</svg>`)}")`;
    return `${sel}::before { -webkit-mask-image: ${svg}; mask-image: ${svg}; }`;
  };
  const lhsIcons = [
    iconMask('html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-queue"]', '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>'),
    iconMask('html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-active"]', '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'),
    iconMask('html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-bots"]', '<rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="5" r="2"/><path d="M12 7v4"/><line x1="8" y1="16" x2="8.01" y2="16"/><line x1="16" y1="16" x2="16.01" y2="16"/>'),
    iconMask('html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-active5"]', '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>'),
    iconMask('html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-missed"]', '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>'),
    iconMask('html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-closed"]', '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>'),
    iconMask('html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="my-active"]', '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
    iconMask('html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="my-missed"]', '<path d="m2 2 20 20"/><path d="M21 15V5a2 2 0 0 0-2-2H9"/><path d="M5 5v16l4-4h8"/>'),
    iconMask('html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="my-closed"]', '<rect x="2" y="4" width="20" height="5" rx="2"/><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="m9.5 14 2 2 3.5-3.5"/>'),
    iconMask('html.siq-lc #content .chat-sidebar #siq-lc-ops-btn', '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>')
  ].join('\n');

  const style = document.createElement('style');
  style.id = 'siq-lc-style';
  style.textContent = `
    html.siq-lc {
      --siq-lc-surface: #ffffff;
      --siq-lc-panel: #f6f7f9;
      --siq-lc-hover: #eceff4;
      --siq-lc-border: #dfe3ea;
      --siq-lc-muted: #64748b;
      --siq-lc-text: #1e293b;
      --siq-lc-accent: #f36d38;
      --siq-lc-accent-soft: rgba(243, 109, 56, 0.12);
      --siq-lc-accent-border: rgba(243, 109, 56, 0.28);
      --siq-lc-badge-bg: #e2e8f0;
      --siq-lc-badge-text: #334155;
      --siq-lc-warn-bg: rgba(245, 158, 11, 0.16);
      --siq-lc-warn-text: #b45309;
      --siq-lc-idle-bg: rgba(245, 158, 11, 0.06);
      --siq-lc-idle-overlay-bg: rgba(255, 255, 255, 0.92);
      --siq-lc-danger: #dc2626;
      --siq-lc-danger-soft: rgba(220, 38, 38, 0.10);
      --siq-lc-danger-border: rgba(220, 38, 38, 0.28);
    }
    html.siq-lc:is(.zsiqdark, .zmNightMode) {
      --siq-lc-surface: #1b1e28;
      --siq-lc-panel: #151821;
      --siq-lc-hover: #252938;
      --siq-lc-border: #2e3343;
      --siq-lc-muted: #94a3b8;
      --siq-lc-text: #e2e8f0;
      --siq-lc-accent: #ff8a5b;
      --siq-lc-accent-soft: rgba(255, 138, 91, 0.14);
      --siq-lc-accent-border: rgba(255, 138, 91, 0.3);
      --siq-lc-badge-bg: #272c3c;
      --siq-lc-badge-text: #cbd5e1;
      --siq-lc-warn-bg: rgba(251, 191, 36, 0.16);
      --siq-lc-warn-text: #fbbf24;
      --siq-lc-idle-bg: rgba(251, 191, 36, 0.07);
      --siq-lc-idle-overlay-bg: rgba(27, 30, 40, 0.90);
      --siq-lc-danger: #f87171;
      --siq-lc-danger-soft: rgba(248, 113, 113, 0.14);
      --siq-lc-danger-border: rgba(248, 113, 113, 0.34);
    }
    html:not(.siq-lc) [data-siq-lc-own] { display: none !important; }
    html.siq-lc #chatarea .msg { font-size: var(--siq-lc-font); line-height: 1.6; }
    html.siq-lc #chatarea .text-msg-div { overflow-wrap: anywhere; }
    html.siq-lc #chatarea :is(textarea,[contenteditable="true"]) { font-family: inherit; font-size: var(--siq-lc-font) !important; line-height: 1.6; }
    html.siq-lc #relinfo.rel-open { min-width: 340px; max-width: 40% !important; }
    html.siq-lc #relinfo .relinfo-data-body { padding-bottom: 64px !important; }
    html.siq-lc #relinfo .prof-usr-from { padding: 14px 12px !important; }
    html.siq-lc #relinfo .prof-usr-from .dsptable { width: 100% !important; table-layout: fixed !important; }
    html.siq-lc #relinfo .prof-usr-from .tbrow > .tbcel:first-child {
      width: 86px !important; max-width: 86px !important; padding-right: 8px !important; font-size: 12px !important;
    }
    html.siq-lc #relinfo .prof-usr-from .tbrow > .tbcel:last-child {
      width: auto !important; overflow-wrap: anywhere !important; word-break: break-word !important;
    }
    html.siq-lc #relinfo [data-siq-lc-sidebar-stack] { display: flex !important; flex-direction: column !important; }
    html.siq-lc #relinfo [data-siq-lc-sidebar-stack] > *, html.siq-lc #relinfo [data-siq-lc-sidebar-contents] > * { flex-shrink: 0; }
    html.siq-lc #relinfo [data-siq-lc-sidebar-contents] { display: contents !important; }
    html.siq-lc #relinfo [data-siq-lc-match-copilot] { order: -1 !important; flex-shrink: 0 !important; margin-top: 0 !important; }
    html.siq-lc #relinfo [data-siq-lc-profile-stack] { display: flex !important; flex-direction: column !important; }
    html.siq-lc #relinfo [data-siq-lc-profile-stack] > * { flex-shrink: 0; }
    html.siq-lc #relinfo [data-siq-lc-profile-meta] { order: 1 !important; }

    /* Slide-out far-left navigation rail */
    html.siq-lc #siq-header :is(.new-hdr-logo, .prd_logo) { border-right: none !important; box-shadow: none !important; background: transparent !important; }
    html.siq-lc #content {
      margin-left: 0 !important; padding-left: 0 !important; left: 0 !important;
      width: 100% !important; max-width: 100% !important;
    }
    html.siq-lc #siq-left-nav {
      position: fixed !important; left: 0 !important; bottom: 0 !important; width: 64px !important;
      z-index: 2147482900 !important;
      transform: translateX(-100%) !important; opacity: 0; pointer-events: none;
      transition: transform .18s cubic-bezier(.22, 1, .36, 1), opacity .15s ease, box-shadow .18s ease !important;
      border-right: 1px solid var(--siq-lc-border);
    }
    html.siq-lc.siq-lc-nav-open #siq-left-nav {
      transform: translateX(0) !important; opacity: 1; pointer-events: auto;
      box-shadow: 8px 0 28px #0007 !important;
    }
    html.siq-lc #siq-lc-nav-toggle {
      position: fixed; left: 62px; top: 9px; z-index: 2147482950;
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      height: 30px; padding: 0 10px;
      border: 1px solid var(--siq-lc-border); border-radius: 999px;
      background: var(--siq-lc-surface); color: var(--siq-lc-text);
      font: 600 11.5px/1 system-ui, sans-serif; cursor: pointer;
      box-shadow: 0 2px 8px #0003;
      transition: background-color .15s ease, border-color .15s ease;
    }
    html.siq-lc #siq-lc-nav-toggle:hover { background: var(--siq-lc-hover); }
    html.siq-lc.siq-lc-nav-open #siq-lc-nav-toggle { background: var(--siq-lc-accent-soft); color: var(--siq-lc-accent); border-color: var(--siq-lc-accent); }
    html.siq-lc #siq-lc-nav-toggle .siq-lc-nav-ico { font-size: 13px; line-height: 1; }

    /* Single-button view switcher */
    html.siq-lc .lhs-switch {
      left: 11px !important; bottom: 12px !important;
      display: inline-flex !important; align-items: center !important; justify-content: center !important;
      width: 36px !important; height: 36px !important; padding: 0 !important;
      border-radius: 999px !important; border: 1px solid var(--siq-lc-border) !important;
      background: var(--siq-lc-surface) !important; box-shadow: 0 3px 12px #0003 !important;
    }
    html.siq-lc.siq-lc-rail-expanded .lhs-switch { left: 14px !important; }
    html.siq-lc .lhs-switch em.sel { display: none !important; }
    html.siq-lc .lhs-switch em:not(.sel) { margin: 0 !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; }

    /* Compact expandable icon rail & Operators popup */
    html.siq-lc #content .side-bar-icon { display: none !important; }
    html.siq-lc #content .chat-sidebar.full-view {
      width: 58px !important; min-width: 58px !important; max-width: 58px !important;
      border-right: 1px solid var(--siq-lc-border); background: var(--siq-lc-panel) !important;
      transition: width .16s ease, min-width .16s ease, max-width .16s ease;
    }
    html.siq-lc.siq-lc-rail-expanded #content .chat-sidebar.full-view {
      width: 214px !important; min-width: 214px !important; max-width: 240px !important;
    }
    html.siq-lc #content .chat-sidebar .resize-handle-wrap { display: none !important; }
    html.siq-lc.siq-lc-rail-expanded #content .chat-sidebar .resize-handle-wrap { display: block !important; }
    html.siq-lc #content :is(.chat-sidebar[data-siq-lc-lhs-list], .chat-sidebar [data-siq-lc-lhs-list]) {
      display: flex !important; flex-direction: column !important; align-items: center;
      height: 100% !important; overflow-y: auto !important; gap: 4px; padding: 8px 6px 56px !important;
    }
    html.siq-lc.siq-lc-rail-expanded #content :is(.chat-sidebar[data-siq-lc-lhs-list], .chat-sidebar [data-siq-lc-lhs-list]) {
      align-items: stretch; gap: 2px; padding: 8px 8px 56px !important;
    }
    html.siq-lc #content :is(.chat-sidebar[data-siq-lc-lhs-list], .chat-sidebar [data-siq-lc-lhs-list]) > * { flex-shrink: 0 !important; }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="hide"] { display: none !important; }
    html.siq-lc #siq-lc-rail-toggle {
      order: 1 !important; display: flex; align-items: center; justify-content: center; gap: 6px;
      width: 42px; height: 28px; margin: 0 0 4px; padding: 0;
      border: 1px solid var(--siq-lc-border); border-radius: 8px;
      background: var(--siq-lc-surface); color: var(--siq-lc-muted);
      font: 600 12px/1 system-ui, sans-serif; cursor: pointer;
      transition: background-color .15s ease, color .15s ease;
    }
    html.siq-lc #siq-lc-rail-toggle:hover { background: var(--siq-lc-hover); color: var(--siq-lc-text); }
    html.siq-lc:not(.siq-lc-rail-expanded) #siq-lc-rail-toggle .siq-lc-rail-lbl { display: none; }
    html.siq-lc.siq-lc-rail-expanded #siq-lc-rail-toggle { width: 100%; justify-content: flex-start; padding: 0 10px; }

    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-hdr"] { order: 10 !important; margin: 2px 4px 4px !important; }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-queue"] { order: 15 !important; }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-active"] { order: 30 !important; }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-bots"] { order: 35 !important; }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-active5"] { order: 40 !important; }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-missed"] { order: 45 !important; }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-closed"] { order: 50 !important; }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="my-hdr"] {
      order: 70 !important; margin: 12px 4px 4px !important; padding-top: 10px !important;
      border-top: 1px solid var(--siq-lc-border);
    }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="my-active"] { order: 71 !important; }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="my-missed"] { order: 72 !important; }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="my-closed"] { order: 73 !important; }
    html.siq-lc #content .chat-sidebar #siq-lc-ops-btn { order: 85 !important; margin-top: auto !important; border: 0; background: transparent; }
    html.siq-lc #content .chat-sidebar #siq-lc-ops-btn .sidebar-title { text-align: left; }

    /* Operators popup */
    html.siq-lc:not(.siq-lc-ops-open) #content .chat-sidebar [data-siq-lc-lhs="dept-operators"] { display: none !important; }
    html.siq-lc.siq-lc-ops-open #content,
    html.siq-lc.siq-lc-ops-open #content .layout-cont,
    html.siq-lc.siq-lc-ops-open #content .chat-sidebar,
    html.siq-lc.siq-lc-ops-open #content .chat-sidebar [data-siq-lc-lhs-list] {
      transform: none !important; filter: none !important; contain: none !important;
    }
    html.siq-lc.siq-lc-ops-open #content .chat-sidebar [data-siq-lc-lhs="dept-operators"] {
      display: flex !important; flex-direction: column; position: fixed !important;
      left: 66px !important; bottom: 58px !important; width: 252px !important; max-height: 340px !important;
      z-index: 2147482850 !important; margin: 0 !important; padding: 12px !important;
      background: var(--siq-lc-surface) !important; border: 1px solid var(--siq-lc-border) !important;
      border-radius: 12px !important; box-shadow: 0 12px 36px #0008 !important; overflow-y: auto !important;
    }
    html.siq-lc.siq-lc-rail-expanded.siq-lc-ops-open #content .chat-sidebar [data-siq-lc-lhs="dept-operators"] { left: 222px !important; }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-operators"] .no_image { display: none !important; }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-operators"] .nodata-wrp { padding: 4px 0 !important; }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-operators"] .norslt-txt { font-size: 12px !important; color: var(--siq-lc-muted) !important; margin: 0 !important; }

    /* Compact vs expanded sidebar items + SVG icons */
    html.siq-lc:not(.siq-lc-rail-expanded) #content .chat-sidebar [data-siq-lc-lhs="dept-hdr"] { display: none !important; }
    html.siq-lc:not(.siq-lc-rail-expanded) #content .chat-sidebar [data-siq-lc-lhs="my-hdr"] {
      width: 28px !important; height: 1px !important; margin: 6px auto !important; padding: 0 !important; overflow: hidden !important;
    }
    html.siq-lc:not(.siq-lc-rail-expanded) #content .chat-sidebar [data-siq-lc-lhs="my-hdr"] * { display: none !important; }
    html.siq-lc #content .chat-sidebar :is([data-siq-lc-lhs="dept-hdr"],[data-siq-lc-lhs="my-hdr"]) .text-transU,
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-operators"] .text-transU {
      font-size: 10.5px !important; letter-spacing: 0.07em !important; color: var(--siq-lc-muted) !important;
    }
    html.siq-lc #content .chat-sidebar .sidebar-lst-item:not([data-siq-lc-lhs="hide"]) {
      position: relative; display: flex !important; align-items: center !important;
      border-radius: 9px !important; color: var(--siq-lc-text) !important; cursor: pointer;
      transition: background-color .15s ease, color .15s ease;
    }
    html.siq-lc #content .chat-sidebar .sidebar-lst-item:not([data-siq-lc-lhs="hide"])::before {
      content: ''; flex-shrink: 0; width: 17px; height: 17px; background-color: currentColor;
      -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;
      -webkit-mask-position: center; mask-position: center;
      -webkit-mask-size: contain; mask-size: contain;
      opacity: 0.88;
    }
    ${lhsIcons}
    html.siq-lc:not(.siq-lc-rail-expanded) #content .chat-sidebar .sidebar-lst-item:not([data-siq-lc-lhs="hide"]) {
      width: 42px !important; height: 38px !important; min-height: 38px !important;
      justify-content: center !important; padding: 0 !important; margin: 0 !important;
      font-size: 0 !important; gap: 0 !important;
    }
    html.siq-lc:not(.siq-lc-rail-expanded) #content .chat-sidebar .sidebar-lst-item > :not(.siq-link) { display: none !important; }
    html.siq-lc:not(.siq-lc-rail-expanded) #content .chat-sidebar .sidebar-lst-item .siq-link {
      position: absolute; top: 2px; right: 2px; min-width: 16px; height: 15px;
      padding: 0 4px; font-size: 9.5px !important; line-height: 15px;
    }
    html.siq-lc:not(.siq-lc-rail-expanded) #content .chat-sidebar :is([data-siq-lc-lhs="dept-closed"],[data-siq-lc-lhs="my-closed"]) .siq-link {
      display: none !important;
    }
    html.siq-lc:not(.siq-lc-rail-expanded) #content .chat-sidebar [data-siq-lc-lhs="dept-active5"] .siq-link {
      font-size: 0 !important; padding: 0 4px !important;
    }
    html.siq-lc:not(.siq-lc-rail-expanded) #content .chat-sidebar [data-siq-lc-lhs="dept-active5"] .siq-link::after {
      content: '5m'; font-size: 9px !important; line-height: 15px;
    }
    html.siq-lc.siq-lc-rail-expanded #content .chat-sidebar .sidebar-lst-item:not([data-siq-lc-lhs="hide"]) {
      min-height: 32px !important; height: auto !important; padding: 6px 8px !important; margin: 0 !important; gap: 7px;
      justify-content: flex-start !important;
    }
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="hide"],
    html.siq-lc #content .chat-sidebar .sidebar-lst-item[data-siq-lc-lhs="hide"] { display: none !important; }
    html.siq-lc.siq-lc-rail-expanded #content .chat-sidebar .sidebar-lst-item::before { width: 15px; height: 15px; }
    html.siq-lc.siq-lc-rail-expanded #content .chat-sidebar .sidebar-lst-item .sidebar-title { flex: 1; min-width: 0; }
    html.siq-lc.siq-lc-rail-expanded #content .chat-sidebar .sidebar-lst-item .siq-link { margin-left: auto; }
    html.siq-lc #content .chat-sidebar .sidebar-lst-item:hover { background: var(--siq-lc-hover) !important; }
    html.siq-lc #content .chat-sidebar .sidebar-lst-item.sel:not([data-siq-lc-suppressed-sel]),
    html.siq-lc #content .chat-sidebar #siq-lc-bot-item[data-siq-lc-selected="1"],
    html.siq-lc.siq-lc-ops-open #content .chat-sidebar #siq-lc-ops-btn {
      background: var(--siq-lc-accent-soft) !important; color: var(--siq-lc-accent) !important;
      font-weight: 600 !important; box-shadow: inset 0 0 0 1px var(--siq-lc-accent-border);
    }
    html.siq-lc #content .chat-sidebar .sidebar-lst-item[data-siq-lc-suppressed-sel] {
      background: transparent !important; color: var(--siq-lc-text) !important; font-weight: 400 !important; box-shadow: none !important;
    }
    html.siq-lc #content .chat-sidebar .sidebar-lst-item .siq-link {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 22px; padding: 1px 7px; border-radius: 999px;
      font-size: 11px; font-weight: 600;
      background: var(--siq-lc-badge-bg); color: var(--siq-lc-badge-text);
    }
    html.siq-lc #content .chat-sidebar [data-siq-lc-has-queue="1"] .siq-link,
    html.siq-lc #content .chat-sidebar [data-siq-lc-lhs="dept-active5"] .siq-link {
      background: var(--siq-lc-warn-bg) !important; color: var(--siq-lc-warn-text) !important;
    }
    html.siq-lc #content .chat-sidebar .sidebar-lst-item .siq-link[data-siq-lc-human-count] { font-size: 0 !important; }
    html.siq-lc #content .chat-sidebar .sidebar-lst-item .siq-link[data-siq-lc-human-count]::after { content: attr(data-siq-lc-human-count); font-size: 11px !important; }
    html.siq-lc:not(.siq-lc-rail-expanded) #content .chat-sidebar .sidebar-lst-item .siq-link[data-siq-lc-human-count]::after { font-size: 9.5px !important; line-height: 15px; }

    /* Bot vs Human split indicators */
    html.siq-lc .col1 .user-head [data-siq-lc-split-count] { font-size: 0 !important; }
    html.siq-lc .col1 .user-head [data-siq-lc-split-count]::after { content: attr(data-siq-lc-split-count); font-size: 12px !important; }
    html.siq-lc .col1 .user-head [data-siq-lc-title-override] { font-size: 0 !important; }
    html.siq-lc .col1 .user-head [data-siq-lc-title-override]::after { content: attr(data-siq-lc-title-override); font-size: 14px !important; }
    html.siq-lc #siq-lc-split-bar {
      display: grid; grid-template-columns: 1fr 1fr; gap: 6px;
      padding: 6px 10px 8px; border-bottom: 1px solid var(--siq-lc-border);
      background: var(--siq-lc-panel);
    }
    html.siq-lc #siq-lc-split-bar button {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      height: 26px; padding: 0 8px; border-radius: 7px;
      border: 1px solid var(--siq-lc-border); background: var(--siq-lc-surface); color: var(--siq-lc-muted);
      font: 600 12px/1 system-ui, sans-serif; cursor: pointer;
      transition: background-color .15s ease, color .15s ease, border-color .15s ease;
    }
    html.siq-lc #siq-lc-split-bar button:hover { color: var(--siq-lc-text); background: var(--siq-lc-hover); }
    html.siq-lc #siq-lc-split-bar button[aria-selected="true"] {
      background: var(--siq-lc-accent-soft); color: var(--siq-lc-accent); border-color: var(--siq-lc-accent-border);
    }
    html.siq-lc #siq-lc-split-bar .siq-lc-tab-count {
      padding: 1px 6px; border-radius: 999px; font-size: 11px;
      background: var(--siq-lc-badge-bg); color: var(--siq-lc-badge-text);
    }
    html.siq-lc #siq-lc-split-bar button[aria-selected="true"] .siq-lc-tab-count {
      background: var(--siq-lc-accent); color: #fff;
    }
    html.siq-lc .col1:has(#siq-lc-split-bar:not([hidden])) #chat-list { height: calc(100% - 98px) !important; }
    html.siq-lc #siq-lc-empty-hint {
      margin: 14px 12px; padding: 14px; border: 1px dashed var(--siq-lc-border); border-radius: 10px;
      background: var(--siq-lc-surface); color: var(--siq-lc-muted); text-align: center; font-size: 12.5px;
    }
    html.siq-lc #siq-lc-empty-hint .siq-lc-empty-msg { margin: 0 0 8px; }
    html.siq-lc #siq-lc-empty-hint .siq-lc-empty-btn {
      padding: 5px 10px; border-radius: 7px; border: 1px solid var(--siq-lc-border);
      background: var(--siq-lc-accent-soft); color: var(--siq-lc-accent); font: 600 12px/1.3 system-ui, sans-serif; cursor: pointer;
    }

    /* 1-click Close split button */
    html.siq-lc #siq-lc-quick-close {
      height: 26px; padding: 0 11px; margin: 0;
      display: inline-flex; align-items: center; justify-content: center;
      border: 1px solid var(--siq-lc-border); border-right: 0; border-radius: 5px 0 0 5px;
      background: var(--siq-lc-surface); color: var(--siq-lc-text);
      font: 600 12px/1 system-ui, sans-serif; cursor: pointer; white-space: nowrap;
      transition: background-color .15s ease, color .15s ease, border-color .15s ease;
    }
    html.siq-lc #siq-lc-quick-close:hover:not(:disabled) {
      background: var(--siq-lc-accent-soft); color: var(--siq-lc-accent); border-color: var(--siq-lc-accent-border);
    }
    html.siq-lc #siq-lc-quick-close:disabled { opacity: 0.45; cursor: not-allowed; }
    html.siq-lc #siq-lc-quick-close:not([hidden]) + .chat-endbtn {
      border-radius: 0 5px 5px 0 !important; min-width: 26px !important; width: 26px !important;
      padding: 0 !important; justify-content: center !important;
      border: 1px solid var(--siq-lc-border) !important; background: var(--siq-lc-surface) !important;
    }
    html.siq-lc #siq-lc-quick-close:not([hidden]) + .chat-endbtn:hover { background: var(--siq-lc-hover) !important; }
    html.siq-lc #siq-lc-quick-close:not([hidden]) + .chat-endbtn .elips { display: none !important; }
    html.siq-lc #siq-lc-quick-close:not([hidden]) + .chat-endbtn .fsiq-darrow { margin: 0 !important; }
    html.siq-lc.siq-lc-quick-closing #chatarea .endsession-drpdwn { opacity: 0 !important; pointer-events: none !important; }

    /* Idle chat highlight + bottom-right close overlay (keeps player name/ID clear) */
    html.siq-lc #chat-list .module-list-items:not([data-siq-lc-idle]) .siq-lc-idle-overlay { display: none !important; }
    html.siq-lc #chat-list .module-list-items[data-siq-lc-idle] {
      position: relative !important;
      box-shadow: inset 3px 0 0 var(--siq-lc-warn-text) !important;
      background-color: var(--siq-lc-idle-bg);
    }
    html.siq-lc #chat-list .module-list-items[data-siq-lc-idle] .siq-lc-idle-overlay {
      position: absolute; right: 8px; bottom: 7px; z-index: 4;
      display: inline-flex; align-items: center; gap: 5px;
      padding: 2px 3px 2px 6px; border-radius: 999px;
      background: var(--siq-lc-idle-overlay-bg);
      -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
      box-shadow: -12px 0 12px -4px var(--siq-lc-idle-overlay-bg), 0 1px 4px #0002;
    }
    html.siq-lc.siq-lc-compact #chat-list .module-list-items[data-siq-lc-idle] .siq-lc-idle-overlay { bottom: 5px; }
    html.siq-lc .siq-lc-idle-badge {
      display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border-radius: 999px;
      background: var(--siq-lc-warn-bg); color: var(--siq-lc-warn-text);
      font: 600 10.5px/1 system-ui, sans-serif; white-space: nowrap; pointer-events: none;
    }
    html.siq-lc .siq-lc-idle-close {
      display: inline-flex; align-items: center; justify-content: center;
      height: 22px; padding: 0 9px; border-radius: 999px;
      border: 1px solid var(--siq-lc-danger-border);
      background: var(--siq-lc-danger-soft); color: var(--siq-lc-danger);
      font: 600 11px/1 system-ui, sans-serif; cursor: pointer; white-space: nowrap;
      transition: background-color .15s ease, color .15s ease, border-color .15s ease;
    }
    html.siq-lc .siq-lc-idle-close:hover:not(:disabled) {
      background: var(--siq-lc-danger); color: #fff; border-color: var(--siq-lc-danger);
    }
    html.siq-lc .siq-lc-idle-close:disabled { opacity: 0.65; cursor: wait; }

    html.siq-lc.siq-lc-no-filters #content :is(.chat-sidebar,.side-bar-icon) { display: none !important; }
    html.siq-lc.siq-lc-no-details #relinfo { display: none !important; }
    html.siq-lc.siq-lc-compact #chat-list .module-list-items { min-height: 58px; padding-top: 8px; padding-bottom: 8px; }
    html.siq-lc #chat-list :is([data-siq-lc-filtered],[data-siq-lc-bot-hidden]) { display: none !important; }
  `;
  (document.head || ROOT).append(style);

  const host = document.createElement('div');
  host.id = 'siq-lc-tools';
  // Shadow DOM keeps SalesIQ's global CSS out of the controls.
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      :host { --lc-bg: #fff; --lc-text: #252833; --lc-muted: #6b7280; --lc-border: #dfe2e8; --lc-control: #f3f4f6; --lc-accent: #a43e15; position: fixed; right: 14px; bottom: 38px; z-index: 2147483000; font: 13px/1.5 system-ui, sans-serif; color: var(--lc-text); }
      :host-context(.zsiqdark), :host-context(.zmNightMode) { color-scheme: dark; --lc-bg: #1d202a; --lc-text: #d6dae1; --lc-muted: #a4acbb; --lc-border: #343844; --lc-control: #272b37; --lc-accent: #ffad84; }
      :host([hidden]) { display: none; }
      * { box-sizing: border-box; }
      button,input { font: inherit; }
      button { cursor: pointer; }
      #launch { border: 1px solid var(--lc-border); border-radius: 8px; background: var(--lc-bg); color: var(--lc-accent); box-shadow: 0 3px 15px #0002; padding: 6px 10px; font-size: 12px; font-weight: 650; }
      #panel { position: absolute; right: 0; bottom: 46px; width: 292px; padding: 18px; background: var(--lc-bg); border: 1px solid var(--lc-border); border-radius: 12px; box-shadow: 0 8px 40px #0003; }
      [hidden] { display: none !important; }
      header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
      h2 { font-size: 15px; margin: 0; }
      #close { border: 0; background: transparent; color: inherit; font-size: 19px; padding: 0 5px; }
      label { display: flex; gap: 9px; align-items: center; margin: 11px 0; }
      input[type=checkbox], input[type=range] { accent-color: #df5c28; }
      input[type=search] { width: 100%; border: 1px solid var(--lc-border); border-radius: 6px; padding: 8px; color: var(--lc-text); background: var(--lc-bg); }
      p { color: var(--lc-muted); font-size: 12px; margin: 7px 0; }
      #reset { background: var(--lc-control); color: var(--lc-text); border: 1px solid var(--lc-border); border-radius: 6px; padding: 6px 10px; margin-top: 10px; }
      :focus-visible { outline: 2px solid #d54e1c; outline-offset: 2px; }
    </style>
    <button id="launch" aria-expanded="false" aria-controls="panel">LiveChat view</button>
    <section id="panel" hidden aria-label="LiveChat view settings">
      <header><h2>LiveChat view</h2><button id="close" aria-label="Close settings">×</button></header>
      <label><input id="enabled" type="checkbox">Enable usability tools</label>
      <label><input id="filters" type="checkbox">Show chat filters</label>
      <label><input id="details" type="checkbox">Show visitor details</label>
      <label><input id="compact" type="checkbox">Compact chat list</label>
      <label><input id="splitBots" type="checkbox">Split bot &amp; human chats</label>
      <label for="fontSize">Message size <output id="fontOutput"></output></label>
      <input id="fontSize" aria-label="Message size" type="range" min="13" max="18" step="1">
      <label for="filter">Find in loaded chats</label>
      <input id="filter" type="search" placeholder="Name, chat ID or message…" autocomplete="off">
      <p id="count" role="status" aria-live="polite"></p>
      <p>Filters only the chats SalesIQ has loaded. No messages or customer details are saved.</p>
      <button id="reset">Reset view</button>
    </section>
  `;
  host.hidden = true;
  document.body.append(host);
  const $ = id => shadow.getElementById(id);

  function persist() {
    try { GM_setValue('preferences', { ...prefs }); } catch { /* Current tab still works if storage is unavailable. */ }
  }
  function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
      const chatSidebar = document.querySelector('#content .chat-sidebar');
      const list = document.getElementById('chat-list');
      const chatArea = document.getElementById('chatarea');
      const inChatsRoute = /\/(?:allchats|mychats)(?:\/|$)/i.test(location.pathname);
      active = Boolean(!location.pathname.includes('/settings/') && (chatSidebar || (list && chatArea) || inChatsRoute));
      host.hidden = !active;
      const enabled = active && prefs.enabled;
      ROOT.classList.toggle('siq-lc', enabled);
      ROOT.classList.toggle('siq-lc-rail-expanded', enabled && prefs.sidebarExpanded);
      ROOT.classList.toggle('siq-lc-no-filters', enabled && !prefs.filters);
      ROOT.classList.toggle('siq-lc-no-details', enabled && !prefs.details);
      ROOT.classList.toggle('siq-lc-compact', enabled && prefs.compact);
      const next = [];
      arrangeLeftNav(enabled);
      arrangeViewSwitch(enabled);
      arrangeQuickClose(enabled);
      const lhs = arrangeLeftSidebar(enabled, next);
      arrangeSidebar(enabled, next);
      ROOT.style.setProperty('--siq-lc-font', `${prefs.fontSize}px`);
      const rows = list ? Array.from(list.querySelectorAll('.module-list-items')) : [];
      const activeNativeItem = lhs && lhs.activeNativeItem;
      const isActiveNativeSelected = Boolean(activeNativeItem && activeNativeItem.classList.contains('sel'));
      const showSplit = Boolean(enabled && prefs.splitBots && isActiveNativeSelected);
      const canMarkIdle = Boolean(enabled && isActiveChatListView(lhs));
      const now = new Date();
      let humanCount = 0;
      let botCount = 0;
      let splitTotal = 0;
      let shown = 0;
      for (const row of rows) {
        const bot = isBotRow(row);
        if (bot) botCount++; else humanCount++;
        const botHidden = showSplit && (activeTabMode === 'bot' ? !bot : bot);
        row.toggleAttribute('data-siq-lc-bot-hidden', botHidden);
        const matches = !prefs.enabled || !filter || rowSearchText(row).toLocaleLowerCase().includes(filter);
        row.toggleAttribute('data-siq-lc-filtered', !matches);
        const idleMinutes = canMarkIdle ? getRowIdleMinutes(row, now) : null;
        const isIdle = Boolean(canMarkIdle && idleMinutes !== null && idleMinutes >= IDLE_MINUTES);
        syncIdleRow(row, isIdle, idleMinutes);
        if (!botHidden) {
          splitTotal++;
          if (matches) shown++;
        }
      }
      if (showSplit) {
        lastBotCounts = { human: humanCount, bot: botCount };
        const activeLink = activeNativeItem.querySelector('.siq-link');
        if (activeLink) next.push([activeLink, 'data-siq-lc-human-count', String(humanCount)]);
        const head = document.querySelector('#content .col1 .user-head');
        const countBubble = head && head.querySelector('.count-bubble');
        if (countBubble) next.push([countBubble, 'data-siq-lc-split-count', String(activeTabMode === 'bot' ? botCount : humanCount)]);
        if (activeTabMode === 'bot') {
          next.push([activeNativeItem, 'data-siq-lc-suppressed-sel', '1']);
          if (lhs.botItem) next.push([lhs.botItem, 'data-siq-lc-selected', '1']);
          const titleEl = head && head.querySelector('.elips');
          if (titleEl) next.push([titleEl, 'data-siq-lc-title-override', 'Bot chats']);
        }
      }
      const botCountEl = document.getElementById('siq-lc-bot-count');
      if (botCountEl) {
        const nextText = showSplit ? String(botCount) : (lastBotCounts.bot !== null ? String(lastBotCounts.bot) : '·');
        if (botCountEl.textContent !== nextText) botCountEl.textContent = nextText;
      }
      commitLayoutAttrs(next);
      syncModeUI(showSplit, humanCount, botCount, activeNativeItem);
      const count = `${shown} of ${splitTotal} loaded chats`;
      if ($('count').textContent !== count) $('count').textContent = count;
      for (const key of ['enabled', 'filters', 'details', 'compact', 'splitBots']) $(key).checked = prefs[key];
      $('fontSize').value = prefs.fontSize;
      $('fontOutput').textContent = `${prefs.fontSize}px`;
      $('filter').disabled = !prefs.enabled;
    } finally {
      refreshing = false;
    }
  }
  function setPanel(open) {
    $('panel').hidden = !open;
    $('launch').setAttribute('aria-expanded', String(open));
    if (open) $('enabled').focus(); else $('launch').focus();
  }
  $('launch').addEventListener('click', () => setPanel($('panel').hidden));
  $('close').addEventListener('click', () => setPanel(false));
  host.addEventListener('keydown', event => {
    if (event.key === 'Escape') { setPanel(false); event.stopPropagation(); }
  });
  for (const key of ['enabled', 'filters', 'details', 'compact', 'splitBots']) {
    $(key).addEventListener('change', () => { prefs[key] = $(key).checked; persist(); refresh(); });
  }
  $('fontSize').addEventListener('input', () => { prefs.fontSize = Number($('fontSize').value); persist(); refresh(); });
  $('filter').addEventListener('input', () => { filter = $('filter').value.trim().toLocaleLowerCase(); refresh(); });
  $('reset').addEventListener('click', () => { Object.assign(prefs, defaults); activeTabMode = 'human'; filter = ''; $('filter').value = ''; persist(); refresh(); });
  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Toggle LiveChat view', () => { prefs.enabled = !prefs.enabled; persist(); refresh(); });
  }
  let pending = false;
  const schedule = () => {
    if (pending || refreshing) return;
    pending = true;
    queueMicrotask(() => { pending = false; refresh(); });
  };
  // Observe DOM changes only, never read SalesIQ's internal state or intercept requests.
  const isOwnNode = node => {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    return Boolean(el && (host.contains(el) || el === style || el.closest('[data-siq-lc-own]')));
  };
  const observer = new MutationObserver(records => {
    if (records.some(record => !isOwnNode(record.target))) schedule();
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  window.addEventListener('popstate', schedule);
  setInterval(() => { if (active && prefs.enabled && !document.hidden) refresh(); }, 15000);
  refresh();
})();
