/*
 * noBookSlop: evidence weights (log-odds units) and family caps.
 * Starting values from design spec D1 §4.2; to be replaced by calibrated values (spec §10).
 * The version is stored with each cached verdict; changing any number here must bump it.
 */
(function (NBS) {
  NBS.WEIGHTS = Object.freeze({
    version: 'w0.5', // w0.5: review A3: accusations read by their neighbours, publisher needed for the same-author rule, longer imprint list (29 Dec 2026)
    prior: { niche: 0.5, none: -1.0 },
    caps: { A: 4.5, B: 1.0, C: 2.0, D: 2.0, E: 2.0, G: 1.5, R: 1.5 },
    A1_per_review: 1.2, A1_max: 4.0, A1_helpful_bonus: 0.5, A1_helpful_max: 1.0,
    A2_per_review: 0.4, A2_max: 1.0,
    A4_ai: 1.5, A4_symptom: 0.4,
    B1: 0.5, B2: 0.5, B3: 0.5,
    C1_some: 0.3, C1_many: 0.8,
    C2: 1.5,
    C3_high: 0.8,
    D3: 0.4,
    D4: -3.0,
    D5: -2.5,
    D1_fast: 1.0, D1_very_fast: 1.5,
    R1: 1.5,
  });
})(globalThis.NBS);
