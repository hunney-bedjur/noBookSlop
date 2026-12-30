/*
 * noBookSlop: named constants. Every threshold, limit and timeout lives here.
 * Values that differ per build (repository and privacy URLs) are written into
 * build-config.js by tools/build.py from config.json; see config.example.json.
 */
(function (NBS) {
  NBS.CONFIG = Object.freeze({
    // --- Request discipline (spec §5.1; adaptive pacing from v0.1.5) ---------------
    MIN_REQUEST_GAP_MS: 800,         // shortest gap between two Amazon page requests, across all tabs
    MAX_REQUEST_GAP_MS: 4000,        // longest gap after backing off
    MAX_IN_FLIGHT: 3,                // Amazon requests running at once across all tabs; each tab runs one at a time
    SLOW_REPLY_MS: 4000,             // a reply slower than this doubles the gap
    PACE_EASE_AFTER: 10,             // replies in a row at normal speed before the gap shrinks again
    PACE_EASE_STEP_MS: 100,          // how much the gap shrinks each time
    SERVER_ERRORS_BEFORE_PAUSE: 2,   // 5xx replies within the window below that start a pause
    SERVER_ERROR_WINDOW_MS: 5 * 60 * 1000,
    REFUSALS_BEFORE_PAUSE: 3,        // 4xx replies in a row (404 aside; 429 and 403 pause at once) that start a pause
    HOURLY_REQUEST_CAP: 450,         // Amazon requests per rolling hour per browser profile
    HOUR_MS: 60 * 60 * 1000,         // length of the rolling window for the hourly cap
    PAUSE_AFTER_CHECK_MS: 30 * 60 * 1000, // pause after a robot check, sign-in redirect, 429, 403 or repeated errors
    MAX_PAUSE_MS: 6 * 60 * 60 * 1000,     // longest pause a Retry-After header can ask for
    IN_FLIGHT_TIMEOUT_MS: 30 * 1000, // a request not reported back after this is treated as finished
    FETCH_TIMEOUT_MS: 20 * 1000,     // abort a product-page fetch after this

    // --- Cache -------------------------------------------------------------------
    CACHE_TTL_MS: 14 * 24 * 60 * 60 * 1000,         // verdicts are reused for 14 days ...
    CACHE_TTL_FLAGGED_MS: 60 * 24 * 60 * 60 * 1000, // ... AI Slop and Known AI Author verdicts for 60
    CACHE_MAX_ENTRIES: 5000,                        // oldest entries are dropped beyond this
    AUTHOR_TTL_MS: 90 * 24 * 60 * 60 * 1000,        // author records are deleted this long after the author was last seen
    AUTHOR_MAX_RECORDS: 2000,                       // longest-unseen authors are dropped beyond this
    AUTHOR_TOUCH_MS: 24 * 60 * 60 * 1000,           // how often "last seen" is written again
    TIDY_EVERY_MS: 60 * 60 * 1000,                  // expired results and authors are deleted at most this often ...
    TIDY_EVERY_WRITES: 50,                          // ... and after this many new results
    LIST_MAX: 5000,                                 // names kept in each of your lists

    // --- Known AI authors list --------------------------------------------------------
    KNOWN_REFRESH_MS: 24 * 60 * 60 * 1000, // download the list at most once a day
    KNOWN_RETRY_MS: 60 * 60 * 1000,        // after a failed download, try again after this
    KNOWN_FETCH_TIMEOUT_MS: 15 * 1000,
    KNOWN_MAX_BYTES: 2 * 1024 * 1024,      // larger downloads are rejected
    KNOWN_MAX_AUTHORS: 20000,
    KNOWN_MAX_NAME_CHARS: 120,
    KNOWN_MAX_ALIASES: 10,
    KNOWN_MAX_EVIDENCE_CHARS: 300,

    // --- Content script ----------------------------------------------------------
    PREFETCH_MARGIN_PX: 1200,        // cards within this distance below the viewport are queued
    CAROUSEL_LOOKAHEAD: 4,           // cards past the last visible one in a carousel that are queued
    RESCAN_DEBOUNCE_MS: 500,         // wait after page mutations before scanning for new tiles ...
    RESCAN_MAX_WAIT_MS: 2000,        // ... but never longer than this on a page that keeps changing
    NOTICE_MS: 10000,                // how long a confirmation with its Undo stays on the page
    MAX_REASONS_SHOWN: 4,            // reasons listed in a banner
    TOOLTIP_REASONS: 2,              // reasons in the Review-first tooltip

    // --- Signals (spec §3) -----------------------------------------------------------
    CHATGPT_RELEASE: '2022-11-30',   // D4 cut-off: a book dated before this is never AI Slop; releases before it do not count for D1
    TITLE_LONG_CHARS: 90,            // C1: titles longer than this count as one stuffing cue
    STYLO_MIN_WORDS: 40,             // C3/B3: texts shorter than this are not scored
    STYLO_HIGH_PER_100: 2.5,         // C3: AI-typical phrases per 100 words for a high score
    STYLO_MEDIUM_PER_100: 1.2,       // C3: phrases per 100 words that count when emoji bullets are also present
    STYLO_LOW_SENTENCE_CV: 0.25,     // C3: sentence-length coefficient of variation below this is uniform
    LOW_STAR_MAX: 3,                 // A2: symptom phrases count only in reviews of this many stars or fewer
    B1_DAYS_AFTER_PUB: 21,           // B1: 5-star reviews within this many days of publication count as clustered
    B1_MIN_REVIEWS: 3,               // B1: clustered 5-star reviews needed
    B2_MIN_AVG: 4.5,                 // B2: average rating at or above this ...
    B2_MAX_RATINGS: 20,              // ... from this many ratings or fewer, in a high-risk niche
    B3_MIN_REVIEWS: 2,               // B3: generic-sounding 5-star reviews needed
    CONSENT_VERSION: 2,              // raise when the disclosure changes what users agreed to; asks everyone again
    HELPFUL_STEP: 10,                // A1: extra evidence per this many helpful votes
    D1_WINDOW_DAYS: 90,              // D1: author releases are counted in the busiest window of this many days
    D1_FAST: 5,                      // D1: releases in that window that count as a fast pace
    D1_VERY_FAST: 10,                // D1: releases in that window that count as a very fast pace
    AUTHOR_MAX_RELEASES: 200,        // releases remembered per author
    TWO_STAR_MIN_PERCENT: 1,         // read the 2-star list only when at least this share of ratings is 2-star

    // --- Scoring (spec §4.3) ----------------------------------------------------------
    SLOP_THRESHOLD: 3.0,             // AI Slop at Balanced sensitivity
    REVIEW_THRESHOLD: 1.5,           // Review first at Balanced sensitivity
    READERS_ALONE: 3,                // this many readers saying the text is AI-made decide AI Slop on their own
    MIN_FAMILIES_FOR_SLOP: 2,        // independent families with positive evidence needed for AI Slop
    SLOP_FAMILIES: ['A', 'C', 'D', 'E', 'G', 'R'], // families that count towards MIN_FAMILIES_FOR_SLOP
    SENSITIVITY_SHIFT: { cautious: 1.0, balanced: 0, strict: -0.5 }, // added to both thresholds
    DEFAULT_SENSITIVITY: 'cautious', // public default until calibration (spec §4.3)
  });
})(globalThis.NBS);
