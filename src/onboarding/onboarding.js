/*
 * noBookSlop: first-run page (spec §7.4). Nothing is read or requested until the user presses
 * Turn on. The text must say what PRIVACY.md says; when it changes what users agreed to, raise
 * CONSENT_VERSION in shared/config.js so that everyone is asked again.
 */
(async function (NBS) {
  'use strict';
  const { h, band, publisher, ask, consented, settings, saveSettings } = NBS.page;
  const mp = NBS.MARKETPLACES['www.amazon.in'];
  const origins = [mp.match];
  const main = h('main', { class: 'col read' });
  const mail = NBS.BUILD && NBS.BUILD.contactEmail;
  const from = () => publisher(h('p', {}, 'Made and published by ', h('b', { text: 'hunney_bedjur' }), '.'),
    mail ? h('p', {}, 'Questions, or a book wrongly marked: ', h('a', { href: `mailto:${mail}`, text: mail })) : null);
  const privacyHref = (NBS.BUILD && NBS.BUILD.privacyUrl) || ext.runtime.getURL('pages/privacy.html');
  const downloads = !!(NBS.BUILD && NBS.BUILD.knownAuthorsUrl);
  document.getElementById('app').append(band(), main);

  if (await consented() && await ext.permissions.contains({ origins })) drawOn((await settings()).mode); else drawAsk();

  // ---- before the choice ---------------------------------------------------------------------------
  function drawAsk() {
    const status = h('p', { class: 'muted', role: 'status', 'aria-live': 'polite', text: 'You can change this, or turn it off, at any time from the toolbar button.' });
    const fact = (term, ...lines) => [h('dt', { text: term }), h('dd', {}, lines.map((text) => h('p', { text })))];
    const agree = (mode, cls, text) => h('button', { class: `btn ${cls}`, 'data-mode': mode, text, onclick: async () => {
      // Firefox lets users withhold site access at install. The request must come first, inside the click.
      const ok = await ext.permissions.request({ origins });
      if (!ok) { status.textContent = `Access to ${mp.label} was not granted, so noBookSlop stays off. Choose again to retry.`; return; }
      if (await ask('giveConsent', { mode })) drawOn(mode, true); else status.textContent = 'Your choice could not be saved, so noBookSlop is still off.';
    } });
    main.replaceChildren(
      h('div', { class: 'intro' }, h('h1', { text: 'Before you turn on noBookSlop' }),
        h('p', { class: 'muted', text: `It checks books on ${mp.label} for signs of AI generation. Books with strong signs are greyed out; uncertain ones get a yellow "Review first" bar. It stays off until you choose below.` })),
      h('dl', { class: 'facts' },
        fact('What it reads', 'Book listings: title, author, publisher, date, description and ratings. Reviews, and Amazon\'s summary of them.',
          'Whether you are signed in, from the greeting in the account menu. Your name is not saved.'),
        fact('What it requests', 'For each book on your screen and the next few, the book\'s page. If you are signed in, also its 1-star and sometimes its 2-star reviews. At most 450 requests in an hour, with a pause when Amazon asks for a check or for fewer requests.',
          'Your browser sends these with your Amazon session. Amazon sees them as coming from your account and may treat them as pages you viewed, including books you never clicked on.'),
        fact('What it keeps', 'To avoid asking Amazon twice, it keeps a record in this browser of the books it checked and their authors: 14 days for a book, 60 if it was flagged, 90 for an author. Your lists and settings stay here too. Clear saved results in Options.'),
        fact('What leaves your browser', 'Nothing goes to the publisher: checks run in this browser, and there is no server. No analytics, no advertisements.',
          ...(downloads ? ['Once a day it downloads a public list of known AI authors from GitHub, which sees your IP address as with any download. You can turn this off in Options.'] : [])),
        fact('What it never touches', 'Cart, checkout, payment, order and account pages. Your passwords and cookies. Any other website you visit. It does not run in private windows, so nothing from them is kept.')),
      h('div', { class: 'decide' }, h('h2', { text: 'Do you agree, and when should it check?' }),
        h('p', {}, 'By choosing one of the first two you agree that noBookSlop reads, requests and keeps what is described above. ', h('a', { href: privacyHref, target: '_blank', rel: 'noopener', text: 'Read the full privacy policy' })),
        h('div', { class: 'acts' }, agree('always', 'primary', 'Turn on and keep it on'), agree('ask', '', 'Turn on only when I ask'),
          h('button', { class: 'link', text: 'Not now, leave it off', onclick: () => window.close() })),
        status),
      from());
  }

  // ---- after it --------------------------------------------------------------------------------------
  function drawOn(mode, moved) {
    const asks = mode === 'ask';
    const title = h('h1', { tabindex: '-1', text: 'noBookSlop is on.' });
    main.replaceChildren(
      h('div', { class: 'intro' }, title,
        h('p', { class: 'muted', role: 'status', text: asks ? 'It waits until you press Check this page in the toolbar popup, and then checks that page only.' : 'It checks every book list and book page you open.' })),
      h('div', { class: 'acts' }, h('a', { class: 'btn primary', href: `${mp.origin}/s?i=stripbooks`, text: `Open books on ${mp.label}` }),
        h('button', { class: 'link', text: asks ? 'Check as I browse instead' : 'Check only when I ask instead', onclick: async () => {
          const next = asks ? 'always' : 'ask';
          if (await saveSettings({ mode: next })) drawOn(next, true);
        } }),
        h('a', { class: 'link', href: privacyHref, target: '_blank', rel: 'noopener', text: 'Privacy policy' })),
      from());
    if (moved) { title.focus(); window.scrollTo(0, 0); }
  }
})(globalThis.NBS);
