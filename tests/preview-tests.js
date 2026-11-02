(async () => {
  const result = document.getElementById('test-results');
  const outcomes = [];
  const check = (condition, name) => { if (!condition) throw new Error(name); outcomes.push(name); };
  const wait = () => new Promise(resolve => setTimeout(resolve, 350));
  const root = document.documentElement;
  const shadow = document.getElementById('siq-lc-tools').shadowRoot;
  const input = (id,value) => { const control=shadow.getElementById(id); control.value=value; control.dispatchEvent(new Event('input')); };
  const toggle = id => shadow.getElementById(id).click();
  try {
    check(root.classList.contains('siq-lc'), 'chat layout detected');
    check(getComputedStyle(document.getElementById('chatarea')).backgroundColor === 'rgb(255, 255, 255)', 'light theme applied');
    input('filter','TESTVISITOR');
    check(document.querySelectorAll('[data-siq-lc-filtered]').length === 2, 'case-insensitive filtering');
    toggle('enabled');
    check(!root.classList.contains('siq-lc') && !document.querySelector('[data-siq-lc-filtered]'), 'disable restores all rows');
    toggle('enabled'); input('filter','');
    toggle('details');
    check(getComputedStyle(document.getElementById('relinfo')).display === 'none', 'details toggle works');
    toggle('filters');
    check(getComputedStyle(document.querySelector('.chat-sidebar')).display === 'none', 'filters toggle works');
    input('fontSize',18);
    check(getComputedStyle(document.querySelector('.msg')).fontSize === '18px', 'message font setting works');
    check(Object.keys(window.previewSaved.preferences).sort().join(',') === 'compact,details,enabled,filters,fontSize', 'only preferences persisted');
    input('filter','newvisitor');
    const row = document.createElement('div'); row.className='module-list-items'; row.textContent='NewVisitor';
    document.getElementById('chat-list').append(row); await wait();
    check(!row.hasAttribute('data-siq-lc-filtered') && shadow.getElementById('count').textContent === '1 of 4 loaded chats', 'newly rendered rows handled');
    row.remove(); shadow.getElementById('reset').click();
    const originalPath=location.pathname;
    history.pushState({},'', '/faceit/settings/example'); document.body.append(document.createComment('navigation')); await wait();
    check(!root.classList.contains('siq-lc'), 'settings route excluded');
    history.replaceState({},'', originalPath); window.dispatchEvent(new PopStateEvent('popstate')); await wait();
    check(root.classList.contains('siq-lc'), 'SPA return restores theme');
    const duplicate=document.createElement('script'); duplicate.src='../salesiq-livechat.user.js';
    await new Promise((resolve,reject)=>{duplicate.onload=resolve;duplicate.onerror=reject;document.head.append(duplicate);});
    check(document.querySelectorAll('#siq-lc-tools').length === 1 && document.querySelectorAll('#siq-lc-style').length === 1, 'duplicate injection guarded');
    result.textContent=`${outcomes.length} browser checks passed · synthetic data only`;
    result.dataset.status='passed'; result.dataset.checks=JSON.stringify(outcomes);
  } catch (error) {
    result.textContent=`FAILED: ${error.message}`; result.dataset.status='failed'; console.error(error);
  }
})();
