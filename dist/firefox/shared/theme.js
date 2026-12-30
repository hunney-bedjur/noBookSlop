/*
 * noBookSlop: colour tokens, hunney_bedjur design system v3.2 §2.1. The only place in-page UI takes a colour from.
 * pages/ui.css repeats the same block, because privacy.html runs no script; tests/unit/run.js fails when the two differ
 * and computes the contrast of every pair in use.
 */
(function (NBS) {
  NBS.THEME = Object.freeze({
    // surfaces
    ground: '#1D1C1B', surface: '#262523', raised: '#2F2E2B', hover: '#363431',
    // lines
    hair: '#3B3936', ctl: '#807C75', 'ctl-hover': '#8A867F',
    // crown band and primary fill
    crown: '#EBE4DD', 'crown-hover': '#F6F1EB', 'crown-pressed': '#D9D0C6',
    'on-crown': '#1D1C1B', 'on-crown-muted': '#5C564F', 'on-crown-ok': '#2F7A4E', 'on-crown-attn': '#8A5A00',
    // text
    text: '#EBE4DD', muted: '#B8B1A8', faint: '#9E978E', focus: '#E4576A',
    // crimson trim: brand and position
    crimson: '#A81C32', 'crimson-line': '#E4576A',
    // status families
    'attn-soft': '#33291A', 'attn-text': '#E0BF78', 'done-text': '#8CCBA2',
    fault: '#C0272D', 'fault-soft': '#3A1F1D', 'fault-text': '#F08A80',
    // noBookSlop only (DESIGN.md, Exceptions): notices that sit on Amazon's white page
    'review-bar': '#FFE066', 'review-text': '#1D1C1B', 'review-muted': '#4A4740',
    'known-text': '#FFF8F2', 'known-muted': '#F6DCD9', 'known-deep': '#5E0F1C',
    'page-faint': '#6B6B6B', 'page-line': '#BBBBBB',
  });
  NBS.THEME_VARS = Object.entries(NBS.THEME).map(([k, v]) => `--${k}:${v}`).join(';');
})(globalThis.NBS = globalThis.NBS || {});
