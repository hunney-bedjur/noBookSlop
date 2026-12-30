/*
 * noBookSlop: marketplace profiles (spec §2.2). Adding a marketplace adds an entry here,
 * a selector set in content/selectors.js and saved test pages; the engine does not change.
 * `available: false` profiles are planned but not yet enabled in this release.
 */
(function (NBS) {
  NBS.MARKETPLACES = Object.freeze({
    'www.amazon.in': {
      id: 'amazon.in',
      label: 'amazon.in',
      origin: 'https://www.amazon.in',
      match: 'https://www.amazon.in/*',
      lexicons: ['en', 'hi', 'hi-Latn'],
      selectorSet: 'amazon-2026-12',
      available: true,
      // Format labels that mark a listing as a book (search tile link text or product subtitle).
      bookFormats: ['Paperback', 'Hardcover', 'Kindle Edition', 'Kindle', 'Audible Audiobook', 'Audiobook',
        'Board book', 'Mass Market Paperback', 'Spiral-bound', 'Library Binding', 'Flexibound', 'Loose Leaf'],
      // Breadcrumb roots for books.
      bookRoots: ['Books', 'Kindle Store', 'Kindle eBooks'],
      // Text shown in the account menu when signed out.
      signedOutPattern: /hello,\s*sign\s*in/i,
      // The phrases, labels and formats above are English, so pages in another language are left alone (review A3, F-08).
      language: 'en',
    },
    'www.amazon.com': {
      id: 'amazon.com',
      label: 'amazon.com',
      origin: 'https://www.amazon.com',
      match: 'https://www.amazon.com/*',
      lexicons: ['en'],
      selectorSet: 'amazon-2026-12',
      available: false, // second marketplace, after v1.0.0 (spec §2.1)
      bookFormats: ['Paperback', 'Hardcover', 'Kindle Edition', 'Kindle', 'Audible Audiobook', 'Audiobook',
        'Board book', 'Mass Market Paperback', 'Spiral-bound', 'Library Binding'],
      bookRoots: ['Books', 'Kindle Store', 'Kindle eBooks'],
      signedOutPattern: /hello,\s*sign\s*in/i,
      language: 'en',
    },
  });

  NBS.marketplaceFor = function (hostname) {
    return NBS.MARKETPLACES[hostname] || null;
  };
})(globalThis.NBS);
