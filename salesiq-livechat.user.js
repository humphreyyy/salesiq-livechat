// ==UserScript==
// @name         SalesIQ LiveChat
// @namespace    https://github.com/humphreyyy/salesiq-livechat
// @version      0.1.0
// @description  A LiveChat-inspired chat workspace for SalesIQ: clearer messages, readable text and adjustable panels.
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

  const style = document.createElement('style');
  style.id = 'siq-lc-style';
  style.textContent = `
    html.siq-lc #content { color: #252833; background: #f6f7f9; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
    html.siq-lc #content .layout-cont { gap: 0; padding-top: 0; padding-bottom: 0; }
    html.siq-lc #content .chat-sidebar { background: #f5f6f8 !important; border-right: 1px solid #dfe2e8; border-radius: 0; }
    html.siq-lc #content .chat-sidebar .sidebar-lst-item { min-height: 34px; margin: 2px 5px; padding: 0 10px; border-radius: 7px; color: #555c6b !important; }
    html.siq-lc #content .chat-sidebar .sidebar-lst-item:hover { background: #e9ecf1; }
    html.siq-lc #content .chat-sidebar .sidebar-lst-item.sel { background: #ffeadf !important; color: #a43e15 !important; }
    html.siq-lc #content .chat-sidebar .sidebar-lst-item .siq-link { color: inherit !important; }
    html.siq-lc #content .chat-sidebar .text-transU { color: #6b7280; font-size: 11px; letter-spacing: .06em; }
    html.siq-lc #content .chat-sidebar .opr-name, html.siq-lc #content .chat-sidebar .limit-info { color: #555c6b; }
    html.siq-lc #content .col1 { background: #fff !important; border-right: 1px solid #dfe2e8; border-radius: 0; }
    html.siq-lc #chat-list { background: #fff; }
    html.siq-lc #chat-list .module-list-items { min-height: 76px; padding: 13px 12px; background: #fff !important; border-bottom: 1px solid #eef0f3; color: #272b35; box-sizing: border-box; }
    html.siq-lc #chat-list .module-list-items:hover { background: #f6f7f9 !important; }
    html.siq-lc #chat-list .module-list-items.sel { background: #fff0e8 !important; box-shadow: inset 3px 0 #f36d38; }
    html.siq-lc #chat-list .module-list-desc, html.siq-lc #chat-list .note-title { color: #252833 !important; }
    html.siq-lc #chat-list .note-title { font-size: var(--siq-lc-font); font-weight: 650; }
    html.siq-lc #chat-list :is(.clr6,.clr3,.visit-id,.msg-timer) { color: #646c7b !important; }
    html.siq-lc #chat-list .msg-timer { font-size: 11px; }
    html.siq-lc #content .col2 { min-width: 280px; background: #fff !important; border-radius: 0; }
    html.siq-lc #chatarea { background: #fff !important; color: #252833; }
    html.siq-lc #chatarea .chat-header { min-height: 64px; background: #fff; border-bottom: 1px solid #e5e7ec; }
    html.siq-lc #chatarea .header-tags { background: #fafbfc; border-bottom: 1px solid #eceef2; color: #646c7b; }
    html.siq-lc #chatarea .chattranscript { background: #fff; }
    html.siq-lc #chatarea .chat_conv_cont { padding-right: 24px; padding-left: 58px; }
    html.siq-lc #chatarea .msg-group { margin-top: 20px; }
    html.siq-lc #chatarea .msg { font-size: var(--siq-lc-font); line-height: 1.6; border-radius: 10px; box-shadow: none; }
    html.siq-lc #chatarea .text-msg-div { overflow-wrap: anywhere; }
    html.siq-lc #chatarea .visitormsg .msg { background: #f0f2f5 !important; color: #252833 !important; border: 1px solid #e5e8ed; }
    html.siq-lc #chatarea .agentmsg .msg { background: #e9f0ff !important; color: #23375d !important; border: 1px solid #dce6fb; }
    html.siq-lc #chatarea :is(.visitorname,.agentname) { font-size: 12px; font-weight: 600; color: #5d6573 !important; }
    html.siq-lc #chatarea :is(.chat-info,.msgtime,.ques-msg .clr6) { color: #677080 !important; }
    html.siq-lc #chatarea .ques-msg { color: #252833; }
    html.siq-lc #chatarea :is(textarea,[contenteditable="true"]) { font-family: inherit; font-size: var(--siq-lc-font) !important; line-height: 1.6; }
    html.siq-lc #relinfo { background: #f8f9fb !important; border-left: 1px solid #dfe2e8; border-radius: 0; color: #343a46; }
    html.siq-lc #relinfo :is(.relinfo-data,.relinfo-data-body) { background: #f8f9fb !important; }
    html.siq-lc #relinfo .clr6 { color: #626b7a !important; }
    html.siq-lc #relinfo .clr3 { color: #343a46 !important; }
    html.siq-lc #relinfo a { color: #2457a6; }
    html.siq-lc #relinfo .relinfo-aside-bar { background: #f0f2f6; }
    html.siq-lc #content :is(a,button,[tabindex]):focus-visible { outline: 2px solid #d54e1c; outline-offset: 2px; }
    html.siq-lc.siq-lc-no-filters #content :is(.chat-sidebar,.side-bar-icon) { display: none !important; }
    html.siq-lc.siq-lc-no-details #relinfo { display: none !important; }
    html.siq-lc.siq-lc-compact #chat-list .module-list-items { min-height: 58px; padding-top: 8px; padding-bottom: 8px; }
    html.siq-lc #chat-list [data-siq-lc-filtered] { display: none !important; }
    @media (max-width: 1100px) {
      html.siq-lc #content .chat-sidebar.full-view { max-width: 190px; }
      html.siq-lc #content .col1 { min-width: 230px; }
    }
  `;
  (document.head || ROOT).append(style);

  const host = document.createElement('div');
  host.id = 'siq-lc-tools';
  // Shadow DOM keeps SalesIQ's global CSS out of the controls.
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      :host { position: fixed; right: 20px; bottom: 44px; z-index: 2147483000; font: 13px/1.5 system-ui, sans-serif; color: #252833; }
      :host([hidden]) { display: none; }
      * { box-sizing: border-box; }
      button,input { font: inherit; }
      button { cursor: pointer; }
      #launch { border: 1px solid #e5d2c8; border-radius: 9px; background: #fff; color: #a43e15; box-shadow: 0 3px 15px #0002; padding: 8px 12px; font-weight: 650; }
      #panel { position: absolute; right: 0; bottom: 46px; width: 292px; padding: 18px; background: #fff; border: 1px solid #e1e4ea; border-radius: 12px; box-shadow: 0 8px 40px #0003; }
      [hidden] { display: none !important; }
      header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
      h2 { font-size: 15px; margin: 0; }
      #close { border: 0; background: transparent; font-size: 19px; padding: 0 5px; }
      label { display: flex; gap: 9px; align-items: center; margin: 11px 0; }
      input[type=checkbox], input[type=range] { accent-color: #df5c28; }
      input[type=search] { width: 100%; border: 1px solid #cfd4dd; border-radius: 6px; padding: 8px; color: #252833; background: #fff; }
      p { color: #6b7280; font-size: 12px; margin: 7px 0; }
      #reset { background: #f3f4f6; color: #3a414e; border: 1px solid #dfe2e8; border-radius: 6px; padding: 6px 10px; margin-top: 10px; }
      :focus-visible { outline: 2px solid #d54e1c; outline-offset: 2px; }
    </style>
    <button id="launch" aria-expanded="false" aria-controls="panel">LiveChat view</button>
    <section id="panel" hidden aria-label="LiveChat view settings">
      <header><h2>LiveChat view</h2><button id="close" aria-label="Close settings">×</button></header>
      <label><input id="enabled" type="checkbox">Enable LiveChat styling</label>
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
