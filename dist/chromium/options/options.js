/*
 * noBookSlop: options page (spec §7.4).
 */
(async function (NBS) {
  'use strict';
  const { h, band, publisher, settings, saveSettings, ask, consented, lists, switchButton, segmented, MODES, MODE_HELP, SENSITIVITY, SENSITIVITY_HELP } = NBS.page;
  const LIST_LABELS = { trusted: 'Trusted authors and publishers', blocked: 'Blocked authors and publishers' };
  const DAY_MS = 86400000;
  const col = h('main', { class: 'col form' });
  document.getElementById('app').append(band(), col);
  let undo = null; // { list, value }: the name removed last, offered back until the next change
  render();

  // Changes are saved at once, so the page has no Save button and no filled button.
  async function render(focusId) {
    const s = await settings();
    const l = await lists();
    const agreed = await consented();
    const stats = await ext.runtime.sendMessage({ type: 'cacheStats' }).catch(() => null);
    const known = await ext.runtime.sendMessage({ type: 'knownInfo' }).catch(() => null);
    const setting = (label, help, checked, onChange) => h('div', { class: 'row' }, h('div', {}, h('span', { text: label }), help ? h('span', { class: 'help', text: help }) : null), switchButton(label, checked, onChange));
    const parts = [h('h1', { text: 'Options' })];

    // ---- checking ----------------------------------------------------------------------------
    const help = h('span', { class: 'help', text: SENSITIVITY_HELP[s.sensitivity] });
    const modeHelp = h('span', { class: 'help', text: MODE_HELP[s.mode] });
    const sites = Object.values(NBS.MARKETPLACES).filter((mp) => mp.available).map((mp) => setting(`Check books on ${mp.label}`, null, !!s.marketplaces[mp.id], async (on) => {
      if (on && !(await ext.permissions.contains({ origins: [mp.match] })) && !(await ext.permissions.request({ origins: [mp.match] }))) return false;
      return saveSettings({ marketplaces: { [mp.id]: on } });
    }));
    parts.push(h('section', { class: 'group' },
      agreed ? sites : h('div', {}, h('h2', { text: 'noBookSlop is not turned on yet' }), h('p', { class: 'muted', style: 'margin:4px 0 8px', text: 'It reads nothing until you have seen what it does and turned it on.' }),
        h('a', { href: ext.runtime.getURL('onboarding/onboarding.html'), text: 'See what it does and turn it on' })),
      h('div', { class: 'field' }, h('span', { class: 'lbl', text: 'When to check' }),
        segmented('When to check', MODES, s.mode, (v) => { modeHelp.textContent = MODE_HELP[v]; return saveSettings({ mode: v }); }), modeHelp),
      h('div', { class: 'field' }, h('span', { class: 'lbl', text: 'Sensitivity' }),
        segmented('Sensitivity', SENSITIVITY, s.sensitivity, (v) => { help.textContent = SENSITIVITY_HELP[v]; return saveSettings({ sensitivity: v }); }), help),
      setting('Hide flagged books', 'Show only the notice of a flagged or blocked book. Show anyway still works.', s.hideMode, (on) => saveSettings({ hideMode: on })),
      setting('Read 1-star reviews first', 'When you are signed in. Three readers who say a book is AI-made settle it, unless it was published before ChatGPT.', s.oneStarFirst !== false, (on) => saveSettings({ oneStarFirst: on }))));

    // ---- known AI authors list ---------------------------------------------------------------------
    const day = (ms) => new Date(ms).toLocaleDateString([], { dateStyle: 'medium' });
    if (known && (known.authors || known.url)) { // nothing to show without a list
      const status = [`${known.authors} author${known.authors === 1 ? '' : 's'} on the list${known.updated ? `, updated ${known.updated}` : ''}.`,
        !known.url ? 'It is updated with each new version of noBookSlop.' : known.downloadedAt ? `Downloaded ${day(known.downloadedAt)}; checked for updates once a day.` : 'Not downloaded yet; the copy shipped with noBookSlop is in use.',
        known.error ? `Last download failed: ${known.error}.` : ''].filter(Boolean).join(' ');
      parts.push(h('section', { class: 'group' }, h('h2', { text: 'Known AI authors' }),
        setting('Grey out books by known AI authors', 'They get a crimson Known AI Author notice. Trusting an author overrides the list.', s.knownAuthors !== false, (on) => saveSettings({ knownAuthors: on })),
        h('p', { class: 'help', text: status }),
        NBS.BUILD && NBS.BUILD.repoUrl ? h('div', { class: 'acts' },
          h('a', { href: `${NBS.BUILD.repoUrl}/blob/main/known-authors.json`, target: '_blank', rel: 'noopener', text: 'See the list' }),
          h('a', { href: `${NBS.BUILD.repoUrl}/issues/new?title=${encodeURIComponent('Known AI authors list: ')}`, target: '_blank', rel: 'noopener', text: 'Suggest or dispute an entry' })) : null));
    }

    // ---- lists ---------------------------------------------------------------------------------
    const names = Object.entries(LIST_LABELS).filter(([key]) => l[key].length).map(([key, label]) => h('div', { class: 'names' },
      h('span', { class: 'lbl', text: label }),
      l[key].map((v) => h('div', { class: 'item' }, h('span', { text: v }),
        h('button', { class: 'link', text: 'Remove', 'aria-label': `Remove ${v}`, onclick: async () => {
          if (await ask('listRemove', { list: key, value: v })) { undo = { list: key, value: v }; render('undo'); }
        } })))));
    const fileInput = h('input', { type: 'file', accept: 'application/json', hidden: true, 'aria-label': 'Lists file', onchange: importLists });
    const listMsg = h('p', { class: 'muted', role: 'status' });
    if (undo) {
      listMsg.append(`Removed ${undo.value}. `, h('button', { id: 'undo', class: 'link', text: 'Undo', onclick: async () => {
        const u = undo;
        if (await ask('listAdd', u)) { undo = null; render('lists'); }
      } }));
    }
    parts.push(h('section', { class: 'group' }, h('h2', { id: 'lists', tabindex: '-1', text: 'Your lists' }),
      names.length ? names : h('p', { class: 'muted', text: 'No names yet. Trust or block an author from the notice on a book\'s page.' }),
      listMsg,
      h('div', { class: 'acts' }, names.length ? h('button', { class: 'link', text: 'Export lists', onclick: exportLists }) : null,
        h('button', { class: 'link', text: 'Import lists', onclick: () => fileInput.click() }), fileInput)));

    // ---- saved results: cannot be undone, so it asks first --------------------------------------------
    const n = stats ? stats.entries : 0;
    const days = (ms) => Math.round(ms / DAY_MS);
    const what = `${n} saved book${n === 1 ? '' : 's'}`;
    const zone = h('div', { class: 'acts' });
    const cacheMsg = h('p', { class: 'muted', role: 'status' });
    const offer = () => zone.replaceChildren(h('button', { id: 'clear', class: 'btn', text: 'Clear saved results', onclick: confirm }));
    const confirm = () => {
      const keep = h('button', { class: 'btn', text: 'Keep them', onclick: () => { cacheMsg.textContent = ''; offer(); document.getElementById('clear').focus(); } });
      cacheMsg.textContent = `Clear ${what}, and what is known about their authors? Books you see again are requested from Amazon again.`;
      zone.replaceChildren(keep, h('button', { class: 'link', text: `Clear ${what}`, onclick: async () => { if (await ask('clearCache')) render('saved'); } }));
      keep.focus();
    };
    if (n) offer();
    parts.push(h('section', { class: 'group' }, h('h2', { id: 'saved', tabindex: '-1', text: 'Saved results' }),
      h('p', { class: 'muted', text: !stats ? 'The number of saved books could not be read. Reload this page.'
        : `${n ? `${what}.` : 'No saved books.'} A book is kept for ${days(NBS.CONFIG.CACHE_TTL_MS)} days, ${days(NBS.CONFIG.CACHE_TTL_FLAGGED_MS)} if it was flagged, and an author for ${days(NBS.CONFIG.AUTHOR_TTL_MS)} days after you last saw one of their books.` }),
      n ? [cacheMsg, zone] : null));

    // ---- about -------------------------------------------------------------------------------------
    const mail = NBS.BUILD && NBS.BUILD.contactEmail;
    parts.push(h('section', { class: 'group' }, h('h2', { text: 'About' }),
      h('p', { class: 'muted', text: `noBookSlop ${ext.runtime.getManifest().version}. Verdicts are estimates from public listing data, not proof that a book was written by AI. noBookSlop is not affiliated with or endorsed by Amazon.` }),
      publisher(h('p', {}, 'Made and published by ', h('b', { text: 'hunney_bedjur' }), '.'),
        mail ? h('p', {}, 'Questions, or a book wrongly marked: ', h('a', { href: `mailto:${mail}`, text: mail })) : null),
      h('div', { class: 'acts' },
        h('a', { href: (NBS.BUILD && NBS.BUILD.privacyUrl) || ext.runtime.getURL('pages/privacy.html'), target: '_blank', rel: 'noopener', text: 'Privacy policy' }),
        NBS.BUILD && NBS.BUILD.repoUrl ? h('a', { href: NBS.BUILD.repoUrl, target: '_blank', rel: 'noopener', text: 'Source code' }) : null)));

    col.replaceChildren(...parts);
    const to = focusId && document.getElementById(focusId);
    if (to) to.focus();

    async function exportLists() {
      const data = JSON.stringify({ format: 'nobookslop-lists', version: 1, lists: await lists() }, null, 2);
      const a = h('a', { href: URL.createObjectURL(new Blob([data], { type: 'application/json' })), download: 'nobookslop-lists.json' });
      document.body.append(a); a.click(); a.remove();
    }
    async function importLists() {
      const file = fileInput.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (parsed.format !== 'nobookslop-lists' || !parsed.lists) throw new Error('not a noBookSlop lists file');
        if (await ask('listImport', { lists: parsed.lists })) { undo = null; render('lists'); }
      } catch (e) {
        listMsg.textContent = `Couldn't import ${file.name}: ${e.message}. Your lists are unchanged.`;
      }
    }
  }
})(globalThis.NBS);
