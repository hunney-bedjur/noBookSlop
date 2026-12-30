/*
 * noBookSlop: toolbar popup. One job: what noBookSlop is doing on this page, and the one action that helps.
 * Settings are in Options; "Report a problem" is a second view (design system v3.2 §4.0).
 */
(async function (NBS) {
  'use strict';
  const { h, band, diag, settings, saveSettings, consented, switchButton, MODES, SENSITIVITY } = NBS.page;
  const REFRESH_MS = 1000; // the counts follow the page while the popup is open
  const ICON_OPTIONS = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M2 6 H9 M15 6 H18 M2 14 H5 M11 14 H18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="12" cy="6" r="2.4" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="8" cy="14" r="2.4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  const PAUSE_TEXT = {
    'robot-check': 'Amazon asked for a check.',
    'signin-redirect': 'Amazon asked you to sign in again.',
    'status-503': 'Amazon is not answering right now.',
    'status-429': 'Amazon asked for fewer requests.',
    'status-403': 'Amazon refused a request.',
    'hourly-cap': 'The hourly limit on requests is reached.',
  };
  const app = document.getElementById('app');
  const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
  let host = null;
  try { host = tab && tab.url ? new URL(tab.url).hostname : null; } catch (e) { host = null; }
  const mp = host ? NBS.marketplaceFor(host) : null;
  const home = Object.values(NBS.MARKETPLACES).find((x) => x.available);
  const openTab = (url) => { ext.tabs.create({ url }); window.close(); };
  const openOptions = () => { ext.runtime.openOptionsPage(); window.close(); };

  let shown = '';        // the view on screen, as JSON, so that nothing is redrawn when nothing changed
  let reporting = false; // "Report a problem" is open

  async function refresh() {
    if (reporting) return;
    const s = await settings();
    const agreed = await consented();
    const granted = mp ? await ext.permissions.contains({ origins: [mp.match] }) : false;
    const bg = await ext.runtime.sendMessage({ type: 'getPause' }).catch(() => null);
    // Null when noBookSlop does not run on the page, or the page was open before it was installed.
    const st = mp && tab ? await ext.tabs.sendMessage(tab.id, { type: 'getPageState' }).catch(() => null) : null;
    const view = describe({ s, agreed, granted, bg, st });
    const key = JSON.stringify(view);
    if (reporting || key === shown) return;
    shown = key;
    draw(view);
  }

  // Works out what to say: title, text, tally, warning, action and which controls belong to it.
  function describe({ s, agreed, granted, bg, st }) {
    if (!agreed) return { title: 'noBookSlop is not turned on yet', text: 'It reads nothing until you have seen what it does and turned it on.', action: 'consent' };
    if (!mp) return { title: `Open a book page on ${home.label}`, text: `noBookSlop works on ${home.label} only.`, action: 'shop' };
    if (!mp.available) return { title: `${mp.label} is not supported`, text: `noBookSlop works on ${home.label} only.`, action: 'shop' };
    if (!granted) return { title: `noBookSlop can't read ${mp.label}`, text: 'Access was not granted, or was removed in the browser\'s extension settings.', action: 'allow' };
    if (!s.marketplaces[mp.id]) return { title: `Off for ${mp.label}`, text: 'Nothing is read or requested, and no book is marked.', action: 'on' };
    const v = { controls: true, mode: s.mode, sensitivity: s.sensitivity, report: !!st, signedIn: st ? st.signedIn : null };
    if (!st) return { ...v, title: 'Nothing is checked on this page', text: 'noBookSlop runs on searches, categories, bestseller lists, stores and book pages. If this is one of them, reload it.' };
    if (s.mode === 'ask' && !st.checking) return { ...v, title: 'This page is not checked yet', text: 'Its books are checked until you leave or reload the page.', action: 'check' };
    if (st.pageType === 'language') return { ...v, title: 'This page is not in English', text: `noBookSlop reads ${mp.label} in English only, so nothing here was checked. Change the language in ${mp.label}'s menu to check these books.` };
    if (bg && bg.pausedUntil) {
      const at = new Date(bg.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return { ...v, title: `Paused until ${at}`, warn: ['attn', PAUSE_TEXT[bg.pauseReason] || 'Amazon could not be asked.', 'Books already checked keep their notices.'] };
    }
    if (st.layoutOk === false) return { ...v, title: 'This page could not be read', warn: ['fault', 'Amazon changed the page layout.', 'No new book on it was checked. A report with the saved page helps to fix it.'] };
    if (st.pageType === 'product-not-book') return { ...v, title: 'This product is not a book', text: 'It was not checked.' };
    const c = st.counts;
    const total = c.known + c.slop + c.review + c.blocked + c.none + c.unclear + c.checking + c.later;
    if (!total) return { ...v, title: 'No books found on this page', text: 'If you see books here, reload the page, or report the problem below.' };
    if (st.signedIn === false) v.warn = ['attn', 'Fewer books reach a verdict.', 'Only the few featured reviews can be read. Sign in to Amazon to include the 1-star reviews.'];
    return { ...v, ...tally(c, total, st.pageType === 'product') };
  }

  // Marked books are listed; everything else is one line (design system v3.2 §4.0, rule 7).
  function tally(c, total, single) {
    if (single && total === 1) {
      const one = c.slop ? 'Strong signs of AI generation' : c.known ? 'By a known AI author' : c.review ? 'Some signs of AI generation'
        : c.blocked ? 'Blocked by you' : c.none ? 'No signs found' : c.unclear ? 'This book could not be checked' : 'Checking this book';
      return { title: one, text: c.slop || c.known || c.review ? 'The notice on the page has the reasons.' : null };
    }
    const marked = c.known + c.slop + c.review + c.blocked;
    const title = c.checking ? 'Checking the books on this page' : marked ? `${marked} book${marked === 1 ? '' : 's'} marked` : c.later ? 'No book marked so far' : 'No book marked on this page';
    const rows = [['slop', c.slop, 'AI Slop'], ['slop', c.known, 'Known AI Author'], ['review', c.review, 'Review first'], ['', c.blocked, 'Blocked by you']].filter((r) => r[1]);
    const rest = [c.none ? `${c.none} with no signs found` : null, c.checking ? `${c.checking} being checked` : null,
      c.unclear ? `${c.unclear} could not be checked` : null, c.later ? `${c.later} more when you scroll to ${c.later === 1 ? 'it' : 'them'}` : null].filter(Boolean);
    return { title, rows, rest: rest.length ? sentence(rest) : null };
  }
  const sentence = (parts) => `${parts.join(', ')}.`;
  const labelOf = (list, value) => (list.find(([v]) => v === value) || list[0])[1];

  function draw(v) {
    const ACTIONS = {
      consent: ['See what it does', () => openTab(ext.runtime.getURL('onboarding/onboarding.html'))],
      shop: [`Open books on ${home.label}`, () => openTab(`${home.origin}/s?i=stripbooks`)],
      allow: [mp && `Allow on ${mp.label}`, async () => {
        const ok = await ext.permissions.request({ origins: [mp.match] });
        if (ok && tab) ext.tabs.reload(tab.id);
        window.close();
      }],
      on: [mp && `Turn on for ${mp.label}`, async () => { if (await saveSettings({ marketplaces: { [mp.id]: true } })) refresh(); }],
      check: ['Check this page', async () => { await ext.tabs.sendMessage(tab.id, { type: 'checkNow' }).catch(() => null); window.close(); }],
    };
    const hadFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement.id : null;
    const act = v.action && ACTIONS[v.action];
    const lead = h('div', { class: 'lead' }, h('h1', { id: 'title', tabindex: '-1', text: v.title }),
      v.text ? h('p', { class: 'muted', text: v.text }) : null,
      v.rows && v.rows.length ? h('ul', { class: 'tally' }, v.rows.map(([cls, n, label]) => h('li', { class: cls || null }, h('span', { text: String(n) }), h('span', { text: label })))) : null,
      v.rest ? h('p', { class: 'muted', style: v.rows.length ? 'margin-top:8px' : null, text: v.rest }) : null,
      act ? h('button', { id: 'act', class: 'btn primary', text: act[0], onclick: act[1] }) : null);
    const controls = v.controls ? h('div', { class: 'foot' },
      h('div', { class: 'row' }, h('span', { text: `On for ${mp.label}` }), id('on', switchButton(`On for ${mp.label}`, true, async (on) => {
        const ok = await saveSettings({ marketplaces: { [mp.id]: on } });
        if (ok) refresh();
        return ok;
      }))),
      h('div', { class: 'row' }, h('span', { class: 'muted', text: `${labelOf(MODES, v.mode)}, ${labelOf(SENSITIVITY, v.sensitivity).toLowerCase()} sensitivity` }),
        h('button', { id: 'change', class: 'link', text: 'Change', 'aria-label': 'Change when to check and the sensitivity', onclick: openOptions }))) : null;
    const chip = v.signedIn === true ? h('span', { class: 'chip' }, h('span', { class: 'dot ok' }), 'Signed in')
      : v.signedIn === false ? h('span', { class: 'chip' }, h('span', { class: 'dot attn' }), 'Signed out') : null;
    const parts = [bandOf(chip), h('main', { class: 'pop' }, lead, v.warn ? diag(...v.warn) : null, controls,
      v.report ? h('button', { id: 'problem', class: 'link', style: 'justify-self:start', text: 'Report a problem with this page', onclick: drawReport }) : null)];
    app.replaceChildren(...parts);
    // A control that is gone hands the focus to the title, so the keyboard keeps its place.
    if (hadFocus) (document.getElementById(hadFocus) || document.getElementById('title')).focus();
  }
  function id(value, el) { el.id = value; return el; }
  function bandOf(chip) {
    return band(chip, h('button', { id: 'options', class: 'icon', 'aria-label': 'Options', title: 'Options', svg: ICON_OPTIONS, onclick: openOptions }));
  }

  // ---- second view: material for a report ------------------------------------------------------------
  function drawReport() {
    reporting = true;
    const NO_ANSWER = 'The page did not answer. Reload it and try again.';
    const msg = h('p', { class: 'muted', role: 'status', 'aria-live': 'polite' });
    const out = h('textarea', { class: 'report', readonly: true, hidden: true, rows: '6', 'aria-label': 'Diagnostic report' });
    const copy = h('button', { class: 'btn', text: 'Copy diagnostic report', onclick: async () => {
      const d = await ext.tabs.sendMessage(tab.id, { type: 'getDiagnostics' }).catch(() => null);
      if (!d) { msg.textContent = NO_ANSWER; return; }
      out.value = JSON.stringify({ ...d, browser: navigator.userAgent }, null, 2);
      try { await navigator.clipboard.writeText(out.value); out.hidden = true; msg.textContent = 'Copied. It holds the page structure and the verdicts, no account details.'; }
      catch (e) { out.hidden = false; out.select(); msg.textContent = 'The browser refused the clipboard. Copy the text below.'; }
    } });
    const save = h('button', { class: 'btn', text: 'Save this page', onclick: async () => {
      const r = await ext.tabs.sendMessage(tab.id, { type: 'getPageHtml' }).catch(() => null);
      if (!r || !r.html) { msg.textContent = NO_ANSWER; return; }
      const name = `nobookslop-${r.marketplace}-${r.pageType}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.html`;
      const a = h('a', { href: URL.createObjectURL(new Blob([r.html], { type: 'text/html' })), download: name });
      document.body.append(a); a.click(); a.remove();
      msg.textContent = 'Download started. Your name, delivery location and Amazon identifiers were removed. Look through the file before you share it.';
    } });
    const mail = NBS.BUILD && NBS.BUILD.contactEmail;
    app.replaceChildren(bandOf(null), h('main', { class: 'pop' },
      h('div', { class: 'lead' }, h('h1', { id: 'title', tabindex: '-1', text: 'Report a problem' }),
        h('p', { class: 'muted' }, 'Copy the report, or save the page if books on it were missed. ', mail ? ['Then e-mail it to ', h('a', { href: `mailto:${mail}`, text: mail }), '. '] : null, 'Nothing is sent by itself.')),
      h('div', { class: 'acts' }, copy, save), msg, out,
      h('button', { class: 'link', style: 'justify-self:start', text: 'Back', onclick: () => { reporting = false; shown = ''; refresh().then(() => document.getElementById('title').focus()); } })));
    document.getElementById('title').focus();
  }

  await refresh(); // last, because it uses everything above
  setInterval(refresh, REFRESH_MS);
})(globalThis.NBS);
