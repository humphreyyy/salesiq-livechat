// ==UserScript==
// @name         SalesIQ LiveChat
// @namespace    https://github.com/humphreyyy/salesiq-livechat
// @version      0.1.1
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
  const defaults = { enabled: true, filters: true, details: true, compact: false, fontSize: 15 };
  let saved;
  try { saved = GM_getValue('preferences', {}); } catch { saved = {}; }
  saved = saved && typeof saved === 'object' ? saved : {};
  const prefs = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key,
    typeof value === 'boolean' ? (typeof saved[key] === 'boolean' ? saved[key] : value)
      : (Number.isFinite(saved[key]) ? Math.max(13, Math.min(18, saved[key])) : value)]));
  let filter = '';
  let active = false;
  let copilotLayout = [];

  function arrangeCopilot(enabled) {
    const sidebar = document.getElementById('relinfo');
    const card = enabled && sidebar && Array.from(sidebar.querySelectorAll('.widget-card-list .wid-card-wrap')).find(widget => {
      const header = widget.querySelector(':scope > .wid-card-hdr');
      return header && /\bmatch\s+copilot\b/i.test(header.textContent);
    });
    const body = card && card.closest('.relinfo-data-body');
    const next = [];
    if (body) {
      const wrappers = [];
      for (let parent = card.parentElement; parent && parent !== body; parent = parent.parentElement) wrappers.push(parent);
      if (wrappers.every(parent => /^(DIV|SECTION)$/.test(parent.tagName))) {
        next.push([body, 'siq-lc-sidebar-stack'], [card, 'siq-lc-match-copilot']);
        for (const wrapper of wrappers) next.push([wrapper, 'siq-lc-sidebar-contents']);
      }
    }
    // Change visual order without moving Vue-owned nodes or reloading the widget iframe.
    for (const [element, className] of copilotLayout) {
      if (!next.some(([node, cls]) => node === element && cls === className)) element.classList.remove(className);
    }
    for (const [element, className] of next) element.classList.add(className);
    copilotLayout = next;
  }

  const style = document.createElement('style');
  style.id = 'siq-lc-style';
  style.textContent = `
    html.siq-lc #chatarea .msg { font-size: var(--siq-lc-font); line-height: 1.6; }
    html.siq-lc #chatarea .text-msg-div { overflow-wrap: anywhere; }
    html.siq-lc #chatarea :is(textarea,[contenteditable="true"]) { font-family: inherit; font-size: var(--siq-lc-font) !important; line-height: 1.6; }
    html.siq-lc #relinfo .siq-lc-sidebar-stack { display: flex; flex-direction: column; }
    html.siq-lc #relinfo .siq-lc-sidebar-contents { display: contents; }
    html.siq-lc #relinfo .siq-lc-match-copilot { order: -1; flex-shrink: 0; margin-top: 0 !important; }
    html.siq-lc.siq-lc-no-filters #content :is(.chat-sidebar,.side-bar-icon) { display: none !important; }
    html.siq-lc.siq-lc-no-details #relinfo { display: none !important; }
    html.siq-lc.siq-lc-compact #chat-list .module-list-items { min-height: 58px; padding-top: 8px; padding-bottom: 8px; }
    html.siq-lc #chat-list [data-siq-lc-filtered] { display: none !important; }
  `;
  (document.head || ROOT).append(style);

  const host = document.createElement('div');
  host.id = 'siq-lc-tools';
  // Shadow DOM keeps SalesIQ's global CSS out of the controls.
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      :host { --lc-bg: #fff; --lc-text: #252833; --lc-muted: #6b7280; --lc-border: #dfe2e8; --lc-control: #f3f4f6; --lc-accent: #a43e15; position: fixed; right: 20px; bottom: 44px; z-index: 2147483000; font: 13px/1.5 system-ui, sans-serif; color: var(--lc-text); }
      :host-context(.zsiqdark), :host-context(.zmNightMode) { color-scheme: dark; --lc-bg: #1d202a; --lc-text: #d6dae1; --lc-muted: #a4acbb; --lc-border: #343844; --lc-control: #272b37; --lc-accent: #ffad84; }
      :host([hidden]) { display: none; }
      * { box-sizing: border-box; }
      button,input { font: inherit; }
      button { cursor: pointer; }
      #launch { border: 1px solid var(--lc-border); border-radius: 9px; background: var(--lc-bg); color: var(--lc-accent); box-shadow: 0 3px 15px #0002; padding: 8px 12px; font-weight: 650; }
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
    const list = document.getElementById('chat-list');
    active = Boolean(list && document.getElementById('chatarea') && !location.pathname.includes('/settings/'));
    host.hidden = !active;
    ROOT.classList.toggle('siq-lc', active && prefs.enabled);
    ROOT.classList.toggle('siq-lc-no-filters', active && prefs.enabled && !prefs.filters);
    ROOT.classList.toggle('siq-lc-no-details', active && prefs.enabled && !prefs.details);
    ROOT.classList.toggle('siq-lc-compact', active && prefs.enabled && prefs.compact);
    arrangeCopilot(active && prefs.enabled);
    ROOT.style.setProperty('--siq-lc-font', `${prefs.fontSize}px`);
    let shown = 0;
    const rows = list ? Array.from(list.querySelectorAll('.module-list-items')) : [];
    for (const row of rows) {
      const matches = !prefs.enabled || !filter || row.textContent.toLocaleLowerCase().includes(filter);
      row.toggleAttribute('data-siq-lc-filtered', !matches);
      if (matches) shown++;
    }
    const count = `${shown} of ${rows.length} loaded chats`;
    if ($('count').textContent !== count) $('count').textContent = count;
    for (const key of ['enabled', 'filters', 'details', 'compact']) $(key).checked = prefs[key];
    $('fontSize').value = prefs.fontSize;
    $('fontOutput').textContent = `${prefs.fontSize}px`;
    $('filter').disabled = !prefs.enabled;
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
  for (const key of ['enabled', 'filters', 'details', 'compact']) {
    $(key).addEventListener('change', () => { prefs[key] = $(key).checked; persist(); refresh(); });
  }
  $('fontSize').addEventListener('input', () => { prefs.fontSize = Number($('fontSize').value); persist(); refresh(); });
  $('filter').addEventListener('input', () => { filter = $('filter').value.trim().toLocaleLowerCase(); refresh(); });
  $('reset').addEventListener('click', () => { Object.assign(prefs, defaults); filter = ''; $('filter').value = ''; persist(); refresh(); });
  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Toggle LiveChat view', () => { prefs.enabled = !prefs.enabled; persist(); refresh(); });
  }
  let pending = false;
  const schedule = () => {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; refresh(); }, 150);
  };
  // Observe DOM changes only, never read SalesIQ's internal state or intercept requests.
  const observer = new MutationObserver(records => {
    if (records.some(record => !host.contains(record.target) && record.target !== style)) schedule();
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  window.addEventListener('popstate', schedule);
  refresh();
})();
