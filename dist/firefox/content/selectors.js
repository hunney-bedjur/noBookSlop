/*
 * noBookSlop: selector sets (spec §6.3). Each key lists a primary selector and fallbacks, tried in order.
 *
 * Checked against pages saved from amazon.in, December 2026: search, category, bestseller, store front, a Kindle book's
 * page and its review list. A print book's page has not been checked. The self-test, part of the copied diagnostic report, says
 * which keys match on the page that is open.
 */
(function (NBS) {
  NBS.SELECTORS = Object.freeze({
    'amazon-2026-12': {
      search: {
        card: ['div[data-component-type="s-search-result"][data-asin]'],
        title: ['h2 a span', 'h2 span', 'h2'],
        rating: ['.a-icon-alt', '[aria-label*="out of 5"]'],
        authorRow: ['.a-row.a-size-base.a-color-secondary', '.a-row .a-size-base'],
      },
      product: {
        title: ['#productTitle', '#ebooksProductTitle', '#title'],
        subtitle: ['#productSubtitle', '#subtitle'],
        author: ['#bylineInfo .author a', '#bylineInfo a.contributorNameID', '#bylineInfo a'],
        ratingAvg: ['#acrPopover', '#averageCustomerReviews .a-icon-alt'],
        ratingCount: ['#acrCustomerReviewText', '#acrCustomerReviewLink'],
        description: ['#bookDescription_feature_div', '#productDescription', '#editorialReviews_feature_div'],
        detailRows: ['#detailBullets_feature_div li', '#detailBulletsWrapper_feature_div li', '#productDetailsTable li', '#productDetails_detailBullets_sections1 tr'],
        rpiPublisher: ['#rpi-attribute-book_details-publisher .rpi-attribute-value'],
        rpiDate: ['#rpi-attribute-book_details-publication_date .rpi-attribute-value'],
        breadcrumb: ['#wayfinding-breadcrumbs_feature_div', '#wayfinding-breadcrumbs_container'],
        review: ['[data-hook="review"]', '#cm-cr-dp-review-list > li', '#cm_cr-review_list > li'],
        // 2026 product-page reviews use camelCase hooks (reviewTitle, reviewRichContentContainer); checked
        // on a saved amazon.in page, 21 Dec 2026. The kebab-case hooks are the older layout.
        reviewTitle: ['[data-hook="reviewTitle"]', '[data-hook="review-title"]', '.review-title'],
        reviewBody: ['[data-hook="reviewRichContentContainer"]', '[data-hook="review-body"]', '[data-hook="reviewText"]', '.review-text'],
        reviewStars: ['[data-hook="review-star-rating"]', '[data-hook="cmps-review-star-rating"]', '.review-rating'],
        reviewDate: ['[data-hook="review-date"]', '.review-date'],
        reviewHelpful: ['[data-hook="helpful-vote-statement"]'],
        // overall-summary holds the summary sentence alone (saved amazon.in page, 21 Dec 2026).
        customersSay: ['[data-testid="overall-summary"]', '#product-summary', '[data-hook="cr-insights-widget-summary"]', '#cr-product-insights-cards'],
        bannerAnchor: ['#titleSection', '#title_feature_div', '#booksTitle', '#centerCol'],
      },
      // Review list filtered to 1-star reviews, most helpful first. Signed-in users only.
      // The review list page (2026, "arp") sends its reviews as JSON in script#arp-bootstrap and draws the
      // list with JavaScript, so a fetch sees only the JSON. Checked on a saved amazon.in page, 21 Dec 2026.
      reviewsPage: {
        oneStar: '/product-reviews/{asin}/?filterByStar=one_star&reviewerType=all_reviews&sortBy=helpful&pageNumber=1',
        twoStar: '/product-reviews/{asin}/?filterByStar=two_star&reviewerType=all_reviews&sortBy=helpful&pageNumber=1',
        bootstrap: 'script#arp-bootstrap',
        item: ['li.arp-review-item', 'article.arp-review'],
        title: ['.arp-review-title'],
        body: ['.arp-review-body'],
        stars: ['[aria-label*="out of 5"]'],
        date: ['.arp-review-date'],
      },
      account: ['#nav-link-accountList-nav-line-1', '#nav-link-accountList'],
      robot: {
        form: 'form[action*="validateCaptcha"]',
        text: [/enter the characters you see below/i, /make sure you(?:'|’)re not a robot/i, /robot check/i],
        signinPath: /\/ap\/signin/,
      },
      // Detail-bullet labels, matched at the start of a normalised row.
      labels: {
        publisher: /^publisher\s*:\s*(.+)$/,
        pubDate: /^publication date\s*:\s*(.+)$/,
      },
      // Book cards on the Books store front and in carousels (2026): <bds-unified-book-faceout> web components
      // whose content is in a shadow root. Only the host's attributes are readable. Checked on a saved
      // amazon.in store front, 21 Dec 2026.
      faceout: {
        card: 'bds-unified-book-faceout[data-csa-c-item-id]',
        asinAttr: 'data-csa-c-item-id',
        formatAttr: 'data-csa-c-binding',
      },
      // Category pages (/s?rh=... and /b?node=..., saved amazon.in page, 28 Dec 2026). Two layouts, neither with
      // data-asin: `shelf` items in the Best sellers and Top rated rows, and `grid` cards, which are search tiles
      // without the usual wrapper. The ASIN is in the card's links. Shelf items show no author or format.
      category: {
        shelf: 'li.octopus-pc-item',
        shelfTitle: ['.octopus-pc-asin-title', 'a.octopus-pc-item-link[title]'],
        shelfRating: ['.octopus-pc-asin-review-star .a-icon-alt'],
        grid: '[data-cy="asin-faceout-container"]',
        booksTitle: /\b(books|ebooks|kindle)\b/i, // page title of a books category
      },
      // Bestseller and new-release lists (/gp/bestsellers/..., saved amazon.in page, 28 Dec 2026). The ASIN is the
      // id of the item. Class names starting with _cDEzb_ change between Amazon's builds and are not used.
      ranked: {
        item: '.p13n-sc-uncoverable-faceout[id]',
        frame: '.zg-grid-general-faceout, .zg-carousel-general-faceout', // around the item, without the rank badge
        titleImage: 'img.p13n-product-image[alt], img[alt]',
        smallRow: '.a-row.a-size-small',                                 // author, then format
        rating: 'a[href*="/product-reviews/"][aria-label], [aria-label*="out of 5"]',
      },
      // Cues that a product page is a book (extract.bookCue); any one is enough.
      bookCues: {
        rpiAny: '[id^="rpi-attribute-book_details"]',
        formatSwatches: ['#tmmSwatches', '#formats', '#twister_feature_div'],
        byline: ['#bylineInfo', '#byline'],
        bylineRole: /\((author|editor|illustrator|translator|narrator)\)/i,
        detailRow: /^(isbn-10|isbn-13|print length|page numbers source isbn|file size|reading age)\s*:/,
        docTitle: /(amazon\.[a-z.]+:\s*(books|kindle store)\b|\bebook\b|buy .+ book online)/i,
      },
      // Text-based fallback for the "Customers say" block.
      customersSayHeading: /^customers say$/i,
    },
  });
})(globalThis.NBS);
