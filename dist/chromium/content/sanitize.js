/*
 * noBookSlop: removes personal details from a page before Report a problem > Save this page hands it over (F-06).
 *
 * Works on a copy of the page. The page header, delivery and account blocks, scripts, hidden fields and every
 * attribute outside KEEP_ATTRS are dropped; reviewer names go; what is left is searched for the user's first
 * name, location and Amazon's identifiers. Used by content/main.js and tools/make_real_fixture.py.
 */
(function (NBS) {
  const READER = 'Reader'; // stands in for the user's name
  const REMOVED = '[removed]';
  // Whole blocks that can name the user, their address or what they have looked at.
  const DROP = ['script:not(#arp-bootstrap)', 'style', 'link', 'meta:not([charset])', 'noscript', 'iframe', 'object', 'embed', 'svg', 'template', 'canvas', 'video',
    'nobookslop-ui', '#navbar', '#navbar-main', '#nav-belt', '#nav-main', '#nav-tools', '#nav-flyout-anchor', '#nav-subnav', '#navFooter', '#rhf', '#rhf-container',
    '[id*="glow"]', '[id*="contextualIngress"]', '[id*="DELIVERY"]', '[id*="delivery"]', '[id*="ddmDelivery"]', '[id*="address"]',
    '.a-profile', '.a-profile-name', '.a-profile-avatar', '.arp-reviewer', '[data-hook="genome-widget"]', '[data-hook="review-author"]',
    'input[type="hidden"]:not(#ASIN):not([name="ASIN"])', 'textarea'].join(',');
  // Attributes the selectors use, or that help to repair one.
  const KEEP_ATTRS = new Set(['id', 'class', 'role', 'lang', 'dir', 'charset', 'type', 'name', 'value', 'title', 'alt', 'aria-label', 'href', 'action',
    'data-hook', 'data-testid', 'data-asin', 'data-component-type', 'data-cy', 'data-csa-c-item-id', 'data-csa-c-binding', 'data-csa-c-widget-id', 'data-csa-c-asin-index']);
  const REQUEST_CLASS = /^(?:p[df]_rd_|content-id-)/; // class names that carry the id of one page view
  const IDENTIFIERS = [
    /\b\d{3}-\d{7}-\d{7}\b/g,                          // session and order numbers
    /\bamzn1\.(?!asin\.)[\w.-]+/g,                     // account and device ids; product ids stay
    /[\w.+-]+@[\w-]+\.[\w.-]+/g,                       // e-mail addresses
    /\b(?=[A-Za-z0-9+/]*\d)(?=[A-Za-z0-9+/]*[A-Z])[A-Za-z0-9+/]{40,}={0,2}/g, // tokens
  ];

  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const text = (doc, sel) => { const e = doc.querySelector(sel); return e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : ''; };

  // Words to erase: the first name in the account greeting, the location line and any PIN code in it. In another language the
  // place of the name in the greeting is not known, so every word of the greeting goes (A3 F-08).
  function personalWords(doc) {
    const out = [];
    const greeting = text(doc, '#nav-link-accountList-nav-line-1');
    const name = (greeting.match(/^\s*hello,\s*(.+)$/i) || [])[1] || greeting.replace(/[,!\u0964]/g, ' ').trim();
    if (name && !/sign\s*in/i.test(name)) out.push(name, ...name.split(/\s+/));
    const place = text(doc, '#glow-ingress-line2').replace(/[\u200c\u200e\u200f]/g, '').trim();
    if (/\d/.test(place)) out.push(place, ...(place.match(/\d{5,6}/g) || []));
    const customer = (doc.documentElement.outerHTML.match(/customerId\W{1,12}(A[A-Z0-9]{9,20})/) || [])[1];
    if (customer) out.push(customer);
    return [...new Set(out.map((w) => w.trim()).filter((w) => w.length > 1))].sort((a, b) => b.length - a.length);
  }

  // A product link becomes /dp/ASIN, and a sponsored link to a product keeps that much of its target.
  function cleanUrl(v) {
    let d = v; try { d = decodeURIComponent(v); } catch (e) { /* use it as it is */ }
    const asin = (d.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?![A-Z0-9])/) || [])[1];
    if (asin) return /\/sspa\//.test(v) ? `/sspa/click?url=%2Fdp%2F${asin}` : `/dp/${asin}`;
    try { const u = new URL(v, 'https://page.invalid'); return u.pathname.replace(/\/ref=.*$/, ''); } catch (e) { return ''; }
  }

  // The review list's JSON, reduced to the fields extract.js reads.
  function cleanBootstrap(el) {
    try {
      const d = JSON.parse(el.textContent); const p = d.product || {}; const list = (d.reviewList && d.reviewList.reviews) || [];
      el.textContent = JSON.stringify({
        product: { productTitle: p.productTitle, byline: p.byline, bylineLinks: (p.bylineLinks || []).map((b) => ({ text: b.text })) },
        ratings: { histogram: d.ratings && d.ratings.histogram },
        reviewList: { reviews: list.map((r) => ({ rating: r.rating, title: r.title, body: r.body, helpfulCount: r.helpfulCount, dateText: r.dateText })) },
      }).replace(/</g, '\\u003c');
    } catch (e) { el.remove(); }
  }

  function pageHtml(doc) {
    const words = personalWords(doc);
    const signedOut = /sign\s*in/i.test(text(doc, '#nav-link-accountList-nav-line-1'));
    const hadAccount = !!doc.querySelector('#nav-link-accountList-nav-line-1');
    const root = doc.documentElement.cloneNode(true);
    for (const el of root.querySelectorAll(DROP)) el.remove();
    for (const el of root.querySelectorAll('script#arp-bootstrap')) cleanBootstrap(el);
    const walker = doc.createTreeWalker(root, 128 /* comments */); const comments = [];
    while (walker.nextNode()) comments.push(walker.currentNode);
    for (const c of comments) c.remove();
    for (const el of [root, ...root.querySelectorAll('*')]) {
      for (const a of [...el.attributes]) {
        if (!KEEP_ATTRS.has(a.name) || ((a.name === 'value' || a.name === 'name') && el.id !== 'ASIN' && el.getAttribute('name') !== 'ASIN')) el.removeAttribute(a.name);
        else if (a.name === 'class') el.className = a.value.split(/\s+/).filter((c) => !REQUEST_CLASS.test(c)).join(' ');
        else if (a.name === 'href' || a.name === 'action') el.setAttribute(a.name, cleanUrl(a.value));
      }
    }
    if (hadAccount) { // the signed-in test reads this line, so keep it without the name
      const line = doc.createElement('span'); line.id = 'nav-link-accountList-nav-line-1';
      line.textContent = signedOut ? 'Hello, sign in' : `Hello, ${READER}`;
      (root.querySelector('body') || root).prepend(line);
    }
    let html = `<!DOCTYPE html>\n${root.outerHTML}`;
    for (const re of IDENTIFIERS) html = html.replace(re, REMOVED);
    for (const w of words) html = html.replace(new RegExp(`(?<![\\p{L}\\p{N}])${esc(w)}(?![\\p{L}\\p{N}])`, 'giu'), READER);
    return html;
  }

  NBS.sanitize = { pageHtml };
})(globalThis.NBS);
