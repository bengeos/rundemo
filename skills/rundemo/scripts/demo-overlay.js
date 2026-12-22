/* DemoKit: an in-page presenter overlay for narrated web app demos.
 * Inject the whole file with the browser's JavaScript tool. Safe to inject twice.
 * API (window.DemoKit):
 *   ready(title?, subtitle?)  show a title card with a "Start demo" button (click it for real to unlock audio)
 *   unlock()                  show a small "Enable voice" button (after a page load), returns its coordinates
 *   start(steps, opts?)       run a list of steps in the background; returns immediately
 *   status()                  {state, index, total, label, audio, warnings, error, handoff}
 *   next() pause() resume() stop() mute(bool?) config(opts) voices()
 *   back(n?) replay(step?)    narrate again from n steps back, or from a step number; actions already done are not repeated
 *   say(text) focus(target, tip?) caption(text) card(title, sub, points?) clear() destroy()
 *   start(steps, {dry: true}) is a rehearsal: every action runs, but with no narration, pauses or cursor animation
 * Step: {target, say, tip, action, value, when, focus, waitFor, timeout, pause, required, label, card, sub, points, hold, audio}
 *   audio is the URL of a pre-generated narration clip; without it the browser's own voice speaks
 */
(() => {
  if (window.DemoKit && window.DemoKit.version) return 'DemoKit ' + window.DemoKit.version + ' already loaded';
  const VERSION = '1.7.1';
  const STOP = { stop: true }, JUMP = { jump: true };
  const cfg = { rate: 1, pitch: 1, voice: null, lang: 'en-US', pace: 'auto', accent: '#7c5cff', dim: 0.55,
    muted: false, cursor: true, stepGap: 500, typeDelay: 45, dry: false,
    clipsOnly: false }; // clipsOnly: a line without a clip is shown but not spoken (for a recording)
  const st = { state: 'idle', index: -1, total: 0, label: '', audio: 'locked', warnings: [], error: null, handoff: null };
  let paused = false, stopped = false, skip = false, advanceResolve = null, handoffResolve = null;
  let trackEl = null, tipOn = false;
  let lastSteps = [], acted = new Set(), jumpTo = null; // for replay: the steps, which actions are done, where to jump
  const synth = window.speechSynthesis || null;

  // ---------- DOM (inside a shadow root so page CSS can't interfere) ----------
  const host = document.createElement('div');
  host.id = 'demokit-host';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483000;';
  const shadow = host.attachShadow({ mode: 'open' });
  const css = `
  :host{all:initial}
  .root{position:fixed;inset:0;pointer-events:none;font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--a:${cfg.accent};--d:${cfg.dim}}
  .root *{box-sizing:border-box}
  .spot{position:fixed;border-radius:10px;box-shadow:0 0 0 3px var(--a),0 0 0 9999px rgba(0,0,0,var(--d));transition:left .45s cubic-bezier(.2,.8,.2,1),top .45s cubic-bezier(.2,.8,.2,1),width .45s,height .45s,opacity .3s;opacity:0}
  .on{opacity:1!important}
  .tip{position:fixed;max-width:340px;background:#fff;color:#16161d;padding:12px 14px;border-radius:10px;box-shadow:0 12px 32px rgba(0,0,0,.32);border-top:4px solid var(--a);opacity:0;transform:translateY(6px);transition:opacity .25s,transform .25s}
  .tip.on{transform:none}
  .cap{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);width:max-content;max-width:min(880px,92vw);background:rgba(18,18,26,.93);color:#fff;padding:12px 18px;border-radius:12px;font-size:17px;opacity:0;transition:opacity .25s;display:flex;gap:12px;align-items:baseline}
  .cap .n{font-size:12px;opacity:.6;white-space:nowrap}
  .cur{position:fixed;width:26px;height:26px;left:-60px;top:-60px;transition:left .6s cubic-bezier(.3,.7,.2,1),top .6s cubic-bezier(.3,.7,.2,1);filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))}
  .rip{position:fixed;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:3px solid var(--a);animation:r .55s ease-out forwards}
  @keyframes r{to{transform:scale(3.2);opacity:0}}
  .card{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(14,14,22,.95);color:#fff;text-align:center;opacity:0;transition:opacity .4s;padding:40px}
  .card h1{font-size:44px;margin:0 0 12px;font-weight:700}
  .card p{font-size:20px;opacity:.75;margin:0;max-width:760px}
  .card ul{font-size:20px;line-height:1.6;text-align:left;margin:24px 0 0;padding-left:26px;max-width:760px}
  .start{pointer-events:auto;cursor:pointer;margin-top:30px;font:600 18px system-ui,sans-serif;padding:14px 30px;border:0;border-radius:999px;background:var(--a);color:#fff}
  .unl{position:fixed;left:16px;bottom:16px;pointer-events:auto;cursor:pointer;font:600 13px system-ui,sans-serif;padding:8px 14px;border:0;border-radius:999px;background:var(--a);color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.3)}
  .badge{position:fixed;top:14px;right:14px;background:rgba(18,18,26,.88);color:#fff;font-size:12px;padding:6px 12px;border-radius:999px;opacity:0;transition:opacity .2s}
  `;
  try { const sh = new CSSStyleSheet(); sh.replaceSync(css); shadow.adoptedStyleSheets = [sh]; }
  catch (e) { const s = document.createElement('style'); s.textContent = css; shadow.appendChild(s); }
  const mk = (cls, parent, tag = 'div') => { const e = document.createElement(tag); e.className = cls; parent.appendChild(e); return e; };
  const root = mk('root', shadow);
  const spot = mk('spot', root), tip = mk('tip', root), cap = mk('cap', root), badge = mk('badge', root), card = mk('card', root);
  const capN = mk('n', cap, 'span'), capT = mk('t', cap, 'span');
  const cur = mk('cur', root);
  cur.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 2l7 19 2.6-7.6L20 11z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  (document.body || document.documentElement).appendChild(host);

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const wait = async ms => { if (cfg.dry) return; const end = Date.now() + ms; while (Date.now() < end && !skip && !stopped) await sleep(Math.min(100, end - Date.now())); };
  const gate = async () => { while (paused && !stopped) await sleep(120); if (stopped) throw STOP; if (jumpTo !== null) throw JUMP; };
  const showBadge = t => { badge.textContent = t; badge.classList.toggle('on', !!t); };

  // ---------- finding elements ----------
  const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
  function find(t) {
    if (!t) return null;
    if (t instanceof Element) return t;
    if (typeof t === 'string' && t.startsWith('text=')) {
      const q = t.slice(5).trim().toLowerCase();
      const sel = 'button,a,[role=button],[role=tab],[role=menuitem],[role=link],label,input,select,textarea,summary,h1,h2,h3,h4,h5,li,td,th,dt,p,span,div';
      let best = null, bestScore = Infinity;
      for (const el of document.querySelectorAll(sel)) {
        if (host.contains(el)) continue;
        const txt = (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().toLowerCase();
        if (!txt || !txt.includes(q) || !visible(el)) continue;
        const interactive = /^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(el.tagName) || el.getAttribute('role');
        const score = txt.length - (txt === q ? 1000 : 0) - (interactive ? 50 : 0);
        if (score < bestScore) { best = el; bestScore = score; }
      }
      return best;
    }
    try { const all = [...document.querySelectorAll(t)]; return all.find(visible) || all[0] || null; } catch (e) { return null; }
  }
  async function waitFor(t, timeout = 8000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) { if (stopped) throw STOP; if (jumpTo !== null) throw JUMP; const el = find(t); if (el) return el; await sleep(150); }
    return null;
  }

  // ---------- visuals ----------
  function placeSpot(el) {
    const r = el.getBoundingClientRect(), p = 6;
    Object.assign(spot.style, { left: (r.left - p) + 'px', top: (r.top - p) + 'px', width: (r.width + 2 * p) + 'px', height: (r.height + 2 * p) + 'px' });
  }
  function placeTip(el) {
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, W = innerWidth, H = innerHeight;
    let top = r.bottom + 14, left = r.left + r.width / 2 - w / 2;
    if (top + h > H - 100) top = r.top - h - 14;
    if (top < 8) { top = Math.max(8, Math.min(r.top, H - h - 100)); left = r.right + 14 + w < W ? r.right + 14 : r.left - w - 14; }
    tip.style.left = Math.max(10, Math.min(left, W - w - 10)) + 'px';
    tip.style.top = Math.max(8, top) + 'px';
  }
  (function loop() { if (trackEl) { if (!trackEl.isConnected) { focusOff(); } else { placeSpot(trackEl); if (tipOn) placeTip(trackEl); } } requestAnimationFrame(loop); })();
  function focusOn(el, text) {
    trackEl = el; placeSpot(el); spot.classList.add('on');
    if (text) { tip.textContent = text; tipOn = true; placeTip(el); tip.classList.add('on'); } else tipOff();
  }
  function tipOff() { tipOn = false; tip.classList.remove('on'); }
  function focusOff() { trackEl = null; spot.classList.remove('on'); tipOff(); }
  function caption(text) {
    capT.textContent = text || ''; capN.textContent = st.total ? `${st.index + 1}/${st.total}` : '';
    cap.classList.toggle('on', !!text);
  }
  async function moveCursor(el) {
    if (!cfg.cursor || cfg.dry) return;
    const r = el.getBoundingClientRect();
    cur.style.left = (r.left + Math.min(r.width / 2, 40)) + 'px'; cur.style.top = (r.top + r.height / 2) + 'px';
    await sleep(650);
  }
  function ripple(el) {
    const r = el.getBoundingClientRect(), d = mk('rip', root);
    d.style.left = (r.left + Math.min(r.width / 2, 40)) + 'px'; d.style.top = (r.top + r.height / 2) + 'px';
    setTimeout(() => d.remove(), 600);
  }
  function showCard(title, sub, withStart, points) {
    card.innerHTML = '';
    const h = mk('', card, 'h1'); h.textContent = title || '';
    if (sub) { const p = mk('', card, 'p'); p.textContent = sub; }
    if (points && points.length) { const ul = mk('', card, 'ul'); for (const t of points) mk('', ul, 'li').textContent = t; }
    let btn = null;
    if (withStart) { btn = mk('start', card, 'button'); btn.textContent = '▶  Start demo'; btn.id = 'demokit-start'; }
    card.classList.add('on'); card.style.pointerEvents = withStart ? 'auto' : 'none';
    return btn;
  }
  function hideCard() { card.classList.remove('on'); card.style.pointerEvents = 'none'; }

  // ---------- speech ----------
  function pickVoice(lang = cfg.lang, voice = cfg.voice, installedOnly = false) {
    if (!synth) return null;
    const vs = synth.getVoices().filter(v => !installedOnly || v.localService); if (!vs.length) return null;
    if (voice) { const q = String(voice).toLowerCase(); const v = vs.find(v => v.name.toLowerCase() === q) || vs.find(v => v.name.toLowerCase().includes(q)); if (v) return v; }
    const base = lang.split('-')[0];
    return vs.find(v => v.lang === lang && /natural|neural|online|google|premium|enhanced/i.test(v.name)) ||
      vs.find(v => v.lang === lang) || vs.find(v => (v.lang || '').startsWith(base)) || null;
  }
  const est = t => Math.max(1200, (t.split(/\s+/).length / (2.6 * cfg.rate)) * 1000 + 500);
  function speakChunk(t) {
    return new Promise(res => {
      let done = false, to = null;
      const fin = () => { if (!done) { done = true; clearTimeout(to); res(); } };
      if (cfg.muted || cfg.clipsOnly || !synth || st.audio === 'blocked') { wait(est(t)).then(fin); return; }
      to = setTimeout(fin, est(t) * 1.7 + 2500); // safety net: Chrome sometimes never fires onend
      const u = new SpeechSynthesisUtterance(t); const v = pickVoice();
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = cfg.lang;
      u.rate = cfg.rate; u.pitch = cfg.pitch;
      u.onstart = () => { st.audio = 'speaking'; };
      u.onend = fin;
      u.onerror = e => { if (e.error === 'not-allowed') { st.audio = 'blocked'; clearTimeout(to); wait(est(t)).then(fin); } else fin(); };
      synth.speak(u);
    });
  }
  // A pre-generated clip (step.audio). Resolves false if it can't play, so the built-in voice takes over.
  function playClip(url) {
    return new Promise(res => {
      const a = new Audio(url); a.playbackRate = cfg.rate;
      const fin = ok => { clearInterval(iv); a.pause(); res(ok); };
      const iv = setInterval(() => {
        if (stopped || skip) return fin(true);
        a.muted = cfg.muted;
        if (paused !== a.paused && !a.ended) paused ? a.pause() : a.play().catch(() => {});
      }, 100);
      a.onended = () => fin(true); a.onerror = () => fin(false);
      a.play().then(() => { st.audio = 'speaking'; if (window.__demokitClip) window.__demokitClip(st.index, Date.now()); }, () => fin(false));
    });
  }
  async function say(text, audio) {
    if (!text) return;
    caption(text);
    if (cfg.dry) return;
    if (audio && !cfg.muted && await playClip(audio)) { if (st.audio === 'speaking') st.audio = 'ok'; return; }
    const chunks = text.match(/[^.!?;:።፧፨፤。！？।؟۔]+[.!?;:።፧፨፤。！？।؟۔]*\s*/g) || [text]; // short chunks avoid Chrome's ~15s cut-off; includes Ethiopic, CJK, Devanagari and Arabic-script sentence marks
    for (const c of chunks) { if (stopped || skip) break; if (c.trim()) await speakChunk(c.trim()); while (paused && !stopped) await sleep(120); }
    if (st.audio === 'speaking') st.audio = 'ok';
  }

  function unlockAudio() {
    st.audio = synth ? 'unlocked' : 'unavailable';
    if (synth) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); }
  }

  // ---------- actions ----------
  function setValue(el, v) {
    if (el.isContentEditable) { el.textContent = v; }
    else {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      const d = Object.getOwnPropertyDescriptor(proto, 'value'); d && d.set ? d.set.call(el, v) : (el.value = v);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const fire = (el, type) => { const C = type.startsWith('pointer') && window.PointerEvent ? PointerEvent : MouseEvent; el.dispatchEvent(new C(type, { bubbles: true, cancelable: true, view: window })); };
  async function doAction(s, el) {
    switch (s.action) {
      case 'click': if (el) { await moveCursor(el); ripple(el); ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach(t => fire(el, t)); el.click(); } break;
      case 'type': if (el) {
        await moveCursor(el); ripple(el); el.focus();
        let v = s.clear === false ? (el.isContentEditable ? el.textContent : el.value || '') : '';
        if (s.clear !== false) setValue(el, '');
        for (const ch of String(s.value ?? '')) { if (stopped) throw STOP; v += ch; setValue(el, v); await sleep(skip || cfg.dry ? 0 : cfg.typeDelay); }
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } break;
      case 'select': if (el) { await moveCursor(el); ripple(el); setValue(el, s.value); el.dispatchEvent(new Event('change', { bubbles: true })); } break;
      case 'hover': if (el) { await moveCursor(el); ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'mousemove'].forEach(t => fire(el, t)); } break;
      case 'scroll': if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); else window.scrollBy({ top: Number(s.value) || 400, behavior: 'smooth' }); await sleep(700); break;
      case 'wait': await (cfg.dry ? sleep : wait)(Number(s.value) || 1000); break;
      case 'agent': // the agent performs this step with real browser input, then calls DemoKit.resume()
        if (el) await moveCursor(el);
        st.state = 'handoff'; st.handoff = s.handoff || s.label || ('step ' + (st.index + 1));
        await new Promise(r => { handoffResolve = r; });
        handoffResolve = null; st.handoff = null; if (stopped) throw STOP; st.state = 'running';
        break;
      default: break;
    }
  }

  // ---------- runner ----------
  async function runStep(s, i, review) {
    if (s.card) { focusOff(); caption(''); showCard(s.card, s.sub, false, s.points); await sleep(400); await say(s.say, s.audio); await wait(s.hold ?? (s.points ? 4000 : 900)); await gate(); hideCard(); caption(''); return; }
    let el = null;
    if (s.target) {
      el = await waitFor(s.target, review ? 1500 : s.timeout || (cfg.dry ? 3000 : 8000));
      if (!el && !review) { st.warnings.push(`step ${i + 1}: not found: ${s.target}`); if (s.required) throw new Error('Required target not found: ' + s.target); }
    }
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 60 || r.bottom > innerHeight - 120) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); await sleep(500); }
      if (s.focus !== false) focusOn(el, s.tip); else { focusOff(); }
    } else if (!s.keepFocus) focusOff();
    if (cfg.dry && window.__demokitShot) { // a rehearsal's picture of this step, without DemoKit's own drawing
      await sleep(300);
      host.style.visibility = 'hidden';
      try { await window.__demokitShot(i); } finally { host.style.visibility = ''; }
    }
    if (review) await say(s.say, s.audio); // a replayed step is narrated again, but its action is not repeated
    else {
      const act = async () => { await doAction(s, el); acted.add(i); };
      if (s.when === 'before') { await act(); await gate(); await say(s.say, s.audio); }
      else if (s.when === 'during') { await Promise.all([say(s.say, s.audio), act()]); }
      else { await say(s.say, s.audio); await gate(); skip = false; await act(); }
      if (s.waitFor && !(await waitFor(s.waitFor, s.timeout || 10000))) st.warnings.push(`step ${i + 1}: waitFor timed out: ${s.waitFor}`);
    }
    skip = false;
    await wait(s.pause ?? cfg.stepGap);
    if (cfg.pace === 'manual' && i < lastSteps.length - 1) {
      await gate();
      st.state = 'waiting'; showBadge('Press → or PageDown to continue');
      await new Promise(r => { advanceResolve = r; }); advanceResolve = null; showBadge('');
      if (stopped) throw STOP; st.state = 'running';
    }
  }
  // `from` is set only when replaying after the demo has ended: it keeps the steps, options and record of actions done
  async function run(steps, opts, from) {
    if (from === undefined) { config({ dry: false, ...(opts || {}) }); lastSteps = steps; acted = new Set(); st.warnings = []; } // a rehearsal must not leave the live run dry
    stopped = false; paused = false; skip = false; jumpTo = null;
    Object.assign(st, { state: 'running', index: -1, total: steps.length, error: null, handoff: null });
    try {
      for (let i = from || 0; i < steps.length; i++) {
        try {
          await gate();
          const s = steps[i], review = acted.has(i); st.index = i; skip = false;
          st.label = s.label || (s.say ? s.say.slice(0, 70) : (s.card || s.action || ''));
          showBadge(review ? '↺ Replaying (actions are not repeated)' : '');
          await runStep(s, i, review);
        } catch (e) { if (e !== JUMP) throw e; }
        if (jumpTo !== null) { i = jumpTo - 1; jumpTo = null; hideCard(); }
      }
      st.state = 'done';
    } catch (e) {
      if (e === STOP) st.state = 'stopped'; else { st.state = 'error'; st.error = String((e && e.message) || e); }
    } finally {
      focusOff(); caption(''); showBadge(''); hideCard();
      if (cfg.cursor) { cur.style.left = '-60px'; cur.style.top = '-60px'; }
    }
    return st;
  }

  // ---------- controls ----------
  function config(o) {
    Object.assign(cfg, o || {});
    root.style.setProperty('--a', cfg.accent); root.style.setProperty('--d', cfg.dim);
    return { ...cfg };
  }
  const active = () => ['running', 'paused', 'waiting', 'handoff'].includes(st.state);
  function next() {
    if (advanceResolve) advanceResolve();
    else if (st.state === 'running') { skip = true; if (synth) synth.cancel(); }
    return st.state;
  }
  function pause() { if (st.state === 'running') { paused = true; st.state = 'paused'; if (synth) synth.pause(); showBadge('⏸ Paused — press . to resume'); } return st.state; }
  function resume() {
    if (st.state === 'handoff' && handoffResolve) { handoffResolve(); return 'running'; }
    if (st.state === 'paused') { paused = false; st.state = 'running'; if (synth) synth.resume(); showBadge(''); }
    return st.state;
  }
  // Narrate again from step n (1-based; default: the current step). Actions already done are not repeated.
  function replay(n) {
    if (!lastSteps.length) return 'nothing to replay';
    if (st.state === 'handoff') return 'handoff';
    const i = Math.max(0, Math.min(n ? n - 1 : st.index, lastSteps.length - 1));
    if (active()) {
      jumpTo = i; skip = true; paused = false; st.state = 'running';
      if (synth) { synth.cancel(); synth.resume(); }
      if (advanceResolve) advanceResolve();
    } else if (['done', 'stopped', 'error'].includes(st.state)) run(lastSteps, null, i).catch(e => { st.state = 'error'; st.error = String(e); });
    else return st.state;
    return 'replaying from step ' + (i + 1);
  }
  const back = n => replay(Math.max(1, st.index + 1 - (n === undefined ? 1 : n)));
  function stop() { stopped = true; paused = false; if (synth) synth.cancel(); if (advanceResolve) advanceResolve(); if (handoffResolve) handoffResolve(); return 'stopping'; }
  function mute(v) { cfg.muted = v === undefined ? !cfg.muted : !!v; if (cfg.muted && synth) synth.cancel(); showBadge(cfg.muted ? '🔇 Muted (captions only)' : ''); setTimeout(() => { if (!paused && !advanceResolve) showBadge(''); }, 1800); return cfg.muted; }

  window.addEventListener('keydown', e => {
    if (!active()) return;
    const t = e.composedPath ? e.composedPath()[0] : e.target;
    const editing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
    let hit = true;
    if (e.key === 'PageDown' || (e.key === 'ArrowRight' && !editing)) next();
    else if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && !editing)) back();
    else if (!editing && (e.key === 'r' || e.key === 'R')) replay();
    else if (e.key === 'Escape') stop();
    else if (!editing && (e.key === '.' || e.key === 'b' || e.key === 'B')) (st.state === 'paused' ? resume() : pause());
    else if (!editing && (e.key === 'm' || e.key === 'M')) mute();
    else hit = false;
    if (hit) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  window.DemoKit = {
    version: VERSION,
    ready(title, sub) {
      Object.assign(st, { state: 'ready-wait' });
      const btn = showCard(title || 'Live demo', sub || '', true);
      btn.addEventListener('click', () => { unlockAudio(); hideCard(); st.state = 'ready'; }, { once: true });
      const r = btn.getBoundingClientRect();
      return JSON.stringify({ shown: '#demokit-start', clickX: Math.round(r.left + r.width / 2), clickY: Math.round(r.top + r.height / 2), note: 'Click it with a real (trusted) click to unlock audio.' });
    },
    unlock() {
      if (st.audio !== 'locked') return JSON.stringify({ already: st.audio });
      let b = shadow.getElementById('demokit-unlock');
      if (!b) { b = mk('unl', root, 'button'); b.id = 'demokit-unlock'; b.textContent = '🔊 Enable voice';
        b.addEventListener('click', () => { unlockAudio(); b.remove(); }, { once: true }); }
      const r = b.getBoundingClientRect();
      return JSON.stringify({ shown: '#demokit-unlock', clickX: Math.round(r.left + r.width / 2), clickY: Math.round(r.top + r.height / 2) });
    },
    start(steps, opts) { if (active()) return 'already running'; run(steps || [], opts).catch(e => { st.state = 'error'; st.error = String(e); }); return 'started'; },
    status() { return JSON.parse(JSON.stringify(st)); },
    next, back, replay, pause, resume, stop, mute, config,
    voices() { return synth ? synth.getVoices().map(v => `${v.name} (${v.lang})`) : []; },
    pickedVoice(lang, voice) { const v = pickVoice(lang, voice, true); return v ? v.name : null; }, // the installed voice a demo would use
    say(text) { say(text); return 'speaking'; },
    focus(target, text) { const el = find(target); if (!el) return 'not found'; el.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => focusOn(el, text), 400); return 'ok'; },
    caption(text) { caption(text); return 'ok'; },
    card(title, sub, points) { if (title) showCard(title, sub, false, points); else hideCard(); return 'ok'; },
    find(target) { const el = find(target); return el ? (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + ' "' + (el.innerText || el.value || '').trim().slice(0, 60) + '"') : null; },
    clear() { focusOff(); caption(''); hideCard(); showBadge(''); return 'ok'; },
    destroy() { stop(); host.remove(); delete window.DemoKit; return 'removed'; },
  };
  if (synth) synth.getVoices(); // warm the voice list
  return 'DemoKit ' + VERSION + ' loaded';
})();
