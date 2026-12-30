/*
 * noBookSlop: adaptive request pacing (v0.1.5). Pure; no storage, no DOM.
 *
 * The gap between Amazon requests starts at MIN_REQUEST_GAP_MS. A slow reply or a 5xx doubles it
 * (up to MAX_REQUEST_GAP_MS); PACE_EASE_AFTER normal replies in a row shrink it by PACE_EASE_STEP_MS.
 * SERVER_ERRORS_BEFORE_PAUSE 5xx replies within SERVER_ERROR_WINDOW_MS start a pause.
 * 429 and 403 pause at once. REFUSALS_BEFORE_PAUSE other 4xx replies in a row (404 aside) also pause.
 * Only a 2xx or 3xx reply counts as normal; a 404 or a request with no reply changes nothing.
 *
 * afterReply(rl, reply, cfg) -> { rl, pause } where reply = { ms, status, now } and pause is a reason
 * string or null. rl is the stored limiter record; a changed copy is returned.
 */
(function (NBS) {
  function gapOf(rl, cfg) {
    const g = Number(rl.gap);
    return Number.isFinite(g) ? Math.min(cfg.MAX_REQUEST_GAP_MS, Math.max(cfg.MIN_REQUEST_GAP_MS, g)) : cfg.MIN_REQUEST_GAP_MS;
  }

  function afterReply(rl, reply, cfg) {
    const out = { ...rl, gap: gapOf(rl, cfg), streak: rl.streak || 0, serverErrors: (rl.serverErrors || []).slice(), refusals: rl.refusals || 0 };
    const now = reply.now;
    out.serverErrors = out.serverErrors.filter((t) => now - t < cfg.SERVER_ERROR_WINDOW_MS);
    const serverError = reply.status >= 500;
    if (serverError) out.serverErrors.push(now);
    const refused = reply.status >= 400 && reply.status < 500 && reply.status !== 404;
    const normal = reply.status >= 200 && reply.status < 400;
    if (refused) out.refusals += 1; else if (normal) out.refusals = 0;
    if (serverError || refused || reply.ms > cfg.SLOW_REPLY_MS) {
      out.gap = Math.min(cfg.MAX_REQUEST_GAP_MS, out.gap * 2);
      out.streak = 0;
    } else if (normal) {
      out.streak += 1;
      if (out.streak >= cfg.PACE_EASE_AFTER) {
        out.gap = Math.max(cfg.MIN_REQUEST_GAP_MS, out.gap - cfg.PACE_EASE_STEP_MS);
        out.streak = 0;
      }
    }
    let pause = null;
    if (reply.status === 429 || reply.status === 403) pause = `status-${reply.status}`;
    else if (out.serverErrors.length >= cfg.SERVER_ERRORS_BEFORE_PAUSE) pause = `status-${serverError ? reply.status : 503}`;
    else if (out.refusals >= cfg.REFUSALS_BEFORE_PAUSE) pause = `status-${reply.status}`;
    if (pause) { out.serverErrors = []; out.refusals = 0; }
    return { rl: out, pause };
  }

  // How long a pause lasts: PAUSE_AFTER_CHECK_MS, or longer when Amazon's Retry-After header asks for it.
  // retryAfter is the raw header value: seconds or an HTTP date.
  function pauseMs(retryAfter, now, cfg) {
    const s = String(retryAfter || '').trim();
    const asked = /^\d+$/.test(s) ? Number(s) * 1000 : (Date.parse(s) - now);
    return Number.isFinite(asked) ? Math.min(cfg.MAX_PAUSE_MS, Math.max(cfg.PAUSE_AFTER_CHECK_MS, asked)) : cfg.PAUSE_AFTER_CHECK_MS;
  }

  NBS.pacing = { gapOf, afterReply, pauseMs };
})(globalThis.NBS);
