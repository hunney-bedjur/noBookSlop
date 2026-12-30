/*
 * noBookSlop: helpers shared by the popup, options and first-run pages.
 */
(function (NBS) {
  const WARN = '<svg class="warn" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2 L19 18 H1 Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M10 8 V12.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="10" cy="15.2" r="1.2" fill="currentColor"/></svg>';

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'svg') el.innerHTML = v; // fixed constants only
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
    return el;
  }

  // The crown band (design system v3.2 §4.1). right: what stands at its right end.
  function band(...right) {
    return h('header', { class: 'band' },
      h('img', { class: 'logo', src: '../icons/logo.svg', alt: 'noBookSlop' }),
      h('span', { class: 'sp' }), right);
  }

  // Who publishes it: the only place outside the notices where the hunney_bedjur badger or claw appears.
  function publisher(...lines) {
    return h('div', { class: 'publisher' }, h('img', { src: '../icons/publisher.png', alt: '' }), h('div', {}, lines));
  }

  // A warning: what is wrong, then what it means. kind: 'attn' or 'fault'.
  function diag(kind, title, text) {
    return h('div', { class: `diag ${kind}`, role: 'alert' }, h('span', { svg: WARN }), h('span', { class: 'dt', text: title }), h('span', { class: 'dd', text }));
  }

  async function settings() {
    const r = await ext.storage.local.get('settings');
    return { mode: 'always', sensitivity: NBS.CONFIG.DEFAULT_SENSITIVITY, hideMode: false, oneStarFirst: true, marketplaces: { 'amazon.in': true }, ...(r.settings || {}) };
  }
  // Changes go through the background, which writes storage one change at a time (background/main.js). Resolves to true
  // when the change was stored; otherwise says so on the page and resolves to false.
  async function ask(type, data) {
    const r = await ext.runtime.sendMessage({ type, ...(data || {}) }).catch(() => null);
    if (r && r.ok !== false) return true;
    if (!document.getElementById('not-saved')) document.body.prepend(h('div', { id: 'not-saved', class: 'notsaved', role: 'alert', text: 'That change could not be saved. Close this page, open it again and retry.' }));
    return false;
  }
  const saveSettings = (patch) => ask('saveSettings', { patch });
  async function consented() {
    const c = (await ext.storage.local.get('consent')).consent;
    return !!(c && c.version === NBS.CONFIG.CONSENT_VERSION);
  }
  async function lists() {
    const r = await ext.storage.local.get('lists');
    return { trusted: [], blocked: [], ...(r.lists || {}) };
  }

  function switchButton(label, checked, onChange) {
    const b = h('button', { class: 'switch', role: 'switch', 'aria-checked': String(!!checked), 'aria-label': label }, h('span'));
    b.addEventListener('click', async () => {
      const next = b.getAttribute('aria-checked') !== 'true';
      b.setAttribute('aria-checked', String(next));
      if (await onChange(next) === false) b.setAttribute('aria-checked', String(!next));
    });
    return b;
  }

  // One choice out of a few: a radio group, so the arrow keys move the choice and the group is one Tab stop.
  function segmented(label, options, value, onChange) {
    const wrap = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
    const press = (x) => { for (const b of wrap.children) { const is = b.dataset.v === x; b.setAttribute('aria-checked', String(is)); b.tabIndex = is ? 0 : -1; } };
    const current = () => wrap.querySelector('[aria-checked="true"]').dataset.v;
    const choose = async (v) => {
      const before = current();
      if (v === before) return;
      press(v);
      if (await onChange(v) === false) press(before);
    };
    for (const [v, text] of options) wrap.append(h('button', { role: 'radio', text, 'data-v': v, onclick: () => choose(v) }));
    wrap.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const all = [...wrap.children];
      const next = all[(all.findIndex((b) => b.dataset.v === current()) + step + all.length) % all.length];
      next.focus(); choose(next.dataset.v);
    });
    press(value);
    return wrap;
  }

  const MODES = [['always', 'Always on'], ['ask', 'Only when I ask']];
  const MODE_HELP = {
    always: 'Books are checked as you browse.',
    ask: 'A page is checked only after you press Check this page in the toolbar popup.',
  };
  const SENSITIVITY = [['cautious', 'Cautious'], ['balanced', 'Balanced'], ['strict', 'Strict']];
  const SENSITIVITY_HELP = {
    cautious: 'Greys out a book when three readers say it is AI-written, or several sources agree strongly.',
    balanced: 'Greys out a book when three readers say it is AI-written, or two sources agree.',
    strict: 'Flags books on less evidence. Expect more wrong flags.',
  };

  NBS.page = { h, band, publisher, diag, settings, saveSettings, ask, consented, lists, switchButton, segmented, MODES, MODE_HELP, SENSITIVITY, SENSITIVITY_HELP };
})(globalThis.NBS);
