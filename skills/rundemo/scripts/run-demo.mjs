#!/usr/bin/env node
// Standalone demo runner: opens a visible Chrome window (the one you screen share) and plays a demo plan
// with DemoKit. Works from any coding agent that can run a shell command.
//
//   node run-demo.mjs <plan.json> [options]
//   node run-demo.mjs --open <url>          open the browser with the demo profile (to sign in first)
//   node run-demo.mjs --scan <url>...       print each page's elements with ready-to-use selectors, then exit
//
// Options:
//   --rehearse            runs every action with no narration or pauses, prints warnings, and saves up to 12
//                         screenshots in <plan name>.shots/ next to the plan (--no-screenshots: none)
//   --record              save the demo as a video, <plan name>.mp4 next to the plan, without opening a window (needs ffmpeg)
//   --segment <n>         start at segment n (1-based)
//   --wait-start          let the presenter click "Start demo" instead of clicking it automatically
//   --keep-open           keep the browser open when the demo ends, for questions (default: close it and exit)
//   --browser <name>      chrome | msedge | chromium (default: first one found)
//   --profile <dir>       browser profile folder (default: ~/.rundemo/profile; keeps sign-ins)
//   --json                print status events as JSON lines (easier for agents to parse)
//   --headless            no visible window (for automated tests only)
//
// Needs Playwright once:  npm install --prefix <this scripts folder> playwright-core
import { readdirSync, readFileSync, readlinkSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { home } from './home.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = n => argv.includes(n);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const valueFlags = ['--segment', '--browser', '--profile', '--open'];
const positional = argv.filter((a, i) => !a.startsWith('--') && !valueFlags.includes(argv[i - 1]));
const json = flag('--json');
const log = (ev, msg, extra = {}) => console.log(json ? JSON.stringify({ ev, msg, ...extra }) : `[demo] ${msg}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

if (flag('--help') || (!positional[0] && !flag('--open'))) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split("\n").slice(1, 21).map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(positional[0] || flag('--open') ? 0 : 1);
}

const record = flag('--record');
if (record) {
  const other = ['--rehearse', '--wait-start', '--keep-open'].find(flag);
  if (other) { console.error(`--record can't be used with ${other}.`); process.exit(1); }
  const missing = (await import('./record.mjs')).ffmpegMissing();
  if (missing) { console.error(missing); process.exit(2); }
}

let pw = null;
for (const m of ['playwright', 'playwright-core']) { try { pw = await import(m); break; } catch { /* try next */ } }
if (!pw) {
  console.error(`Playwright is not installed. Run once:\n  npm install --prefix "${here}" playwright-core\nThen run this command again.`);
  process.exit(2);
}
const chromium = pw.chromium || (pw.default && pw.default.chromium);

const planPath = flag('--scan') || flag('--open') ? null : resolve(positional[0]);
const plan = planPath && JSON.parse(readFileSync(planPath, 'utf8'));
const cloudVoice = !!(plan && plan.options && plan.options.tts) && !flag('--rehearse');

const profile = resolve(opt('--profile', join(home, 'profile')));
mkdirSync(profile, { recursive: true });
// Chrome lets one window use a profile at a time, and marks it with a link that ends in its process number (not on Windows).
let busy = false;
try { process.kill(Number(readlinkSync(join(profile, 'SingletonLock')).split('-').pop()), 0); busy = true; } catch {}
if (busy) {
  console.error('A demo browser window is already open. Close it, then run this again. To keep it open, use another profile folder: --profile <dir>');
  process.exit(3);
}
const wanted = opt('--browser', null);
const channels = wanted ? [wanted === 'chromium' ? undefined : wanted] : ['chrome', 'msedge', undefined];
let ctx = null, lastErr = null;
for (const channel of channels) {
  try {
    ctx = await chromium.launchPersistentContext(profile, {
      headless: record || flag('--headless'), channel, viewport: record ? { width: 1920, height: 1080 } : null,
      bypassCSP: cloudVoice || record, // narration clips are passed to the page as data: URLs, which a strict site policy would block
      args: ['--start-maximized', '--autoplay-policy=no-user-gesture-required'],
      // keep audio on (except in a recording), and hide the "controlled by automated test software" bar on a shared screen
      ignoreDefaultArgs: [...(record ? [] : ['--mute-audio']), '--enable-automation'],
    });
    log('browser', `opened ${channel || 'chromium'} (profile: ${profile})`);
    break;
  } catch (e) { lastErr = e; }
}
if (!ctx) {
  console.error('Could not start a browser. Install Google Chrome or Microsoft Edge, or run: npx playwright install chromium\n' + (lastErr && lastErr.message));
  process.exit(3);
}
const page = ctx.pages()[0] || await ctx.newPage();
let closed = false;
ctx.on('close', () => { closed = true; });

if (flag('--scan')) {
  const scan = readFileSync(join(here, 'scan-page.js'), 'utf8');
  for (const url of positional) {
    try { await page.goto(url); await settle(); console.log(await page.evaluate(scan)); }
    catch (e) { console.log(JSON.stringify({ url, error: e.message })); }
  }
  await ctx.close();
  process.exit(0);
}

if (flag('--open')) {
  await page.goto(opt('--open'));
  log('open', 'Browser open. Sign in or set things up, then close the window when done.');
  while (!closed) await sleep(500);
  process.exit(0);
}

const overlay = readFileSync(join(here, 'demo-overlay.js'), 'utf8');
const rehearse = flag('--rehearse');
const opts = { ...(plan.options || {}), ...(rehearse ? { muted: true, dry: true } : {}), ...(record ? { pace: 'auto', clipsOnly: true } : {}) };
const segments = plan.segments || [{ url: plan.url, steps: plan.steps || [] }];
const startAt = Math.max(1, parseInt(opt('--segment', '1'), 10)) - 1;
const clipFiles = new Map(); // step => its narration clip
if (record ? !opts.muted : cloudVoice) {
  const { ensureAudio } = await import('./tts.mjs');
  const clip = await ensureAudio(plan, planPath, m => log('audio', m), record ? { name: await browserVoice() } : null);
  for (const seg of segments) for (const s of seg.steps || []) {
    const file = s.say && clip(s.say);
    if (file) { clipFiles.set(s, file); s.audio = `data:audio/${file.endsWith('.wav') ? 'wav' : 'mpeg'};base64,` + readFileSync(file).toString('base64'); }
  }
}
const allWarnings = [];

// In a full rehearsal, DemoKit asks for a picture of each step. They are named after the step's number in the whole demo.
const shots = [];
let stepsBefore = 0;
const takeShots = rehearse && startAt === 0 && !flag('--no-screenshots');
if (takeShots) await page.exposeFunction('__demokitShot', async i => {
  try { shots.push({ step: stepsBefore + Number(i) + 1, jpg: await page.screenshot({ type: 'jpeg', quality: 75, scale: 'css' }) }); } catch { /* the page went away */ }
});
async function saveShots() {
  // Compared as small grey pictures: a step that looks like an earlier one adds nothing.
  await page.goto('about:blank');
  const small = await page.evaluate(list => Promise.all(list.map(async src => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement('canvas'); c.width = 160; c.height = 100;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, 160, 100);
    const d = g.getImageData(0, 0, 160, 100).data, grey = [];
    for (let i = 0; i < d.length; i += 4) grey.push((d[i] + d[i + 1] + d[i + 2]) / 3);
    return grey;
  })), shots.map(s => 'data:image/jpeg;base64,' + s.jpg.toString('base64')));
  // The shade most of the page has.
  const background = a => { const n = new Array(32).fill(0); for (const v of a) n[v >> 3]++; return n.indexOf(Math.max(...n)) * 8 + 4; };
  const backs = small.map(background);
  // Different: close to half of what is on the two pages changed. Counted without the background, or a page with much
  // empty space would always look the same.
  const differs = (i, k) => {
    let changed = 0, content = 0;
    small[i].forEach((v, n) => {
      const w = small[k][n], other = Math.abs(v - w) > 12;
      if (other) changed++;
      if (other || Math.abs(v - backs[i]) > 16 || Math.abs(w - backs[k]) > 16) content++;
    });
    return changed > small[i].length * 0.01 && changed / content > 0.45;
  };
  let keep = [];
  small.forEach((_, i) => { if (keep.every(k => differs(i, k))) keep.push(i); });
  if (keep.length > 12) keep = Array.from({ length: 12 }, (_, n) => keep[Math.round(n * (keep.length - 1) / 11)]);
  const dir = join(dirname(planPath), basename(planPath).replace(/\.json$/i, '') + '.shots');
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (/^\d+\.jpg$/.test(f)) rmSync(join(dir, f));
  for (const k of keep) writeFileSync(join(dir, String(shots[k].step).padStart(3, '0') + '.jpg'), shots[k].jpg);
  log('screenshots', `${keep.length} screenshots in ${dir}`);
}

// The voice a live demo would use. Chrome lists voices only on a real page, some time after it opens.
async function browserVoice() {
  const first = segments[startAt];
  if (first && first.url) { await page.goto(first.url); await settle(); }
  await page.evaluate(overlay);
  // On a busy Mac the list can take over 7 seconds, and speech needs a name from it. Elsewhere the language is enough.
  const until = Date.now() + (process.platform === 'darwin' ? 30000 : 3000);
  while (!(await page.evaluate(() => window.DemoKit.voices().length)) && Date.now() < until) await sleep(200);
  return page.evaluate(([l, v]) => window.DemoKit.pickedVoice(l, v), [opts.lang, opts.voice]);
}

async function settle() {
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
}
const evalSafe = async (fn, arg) => { try { return await page.evaluate(fn, arg); } catch (e) { return { __error: e.message }; } };

async function handoff(step) {
  // Do the step with real browser input. step.do: {click}|{fill:[sel,text]}|{press:key}|{goto:url}|{upload:[sel,path]}
  const d = step.do || (step.target ? { click: step.target } : null);
  if (!d) return;
  if (d.click) await page.locator(d.click).first().click();
  else if (d.fill) await page.locator(d.fill[0]).first().fill(d.fill[1]);
  else if (d.press) await page.keyboard.press(d.press);
  else if (d.goto) await page.goto(d.goto);
  else if (d.upload) await page.locator(d.upload[0]).first().setInputFiles(resolve(dirname(planPath), d.upload[1]));
}

let recorder = null, current = [], failed = false;
if (record) {
  recorder = await (await import('./record.mjs')).createRecorder(page);
  process.on('exit', () => recorder.discard());
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));
  page.on('crash', () => { failed = true; });
  await page.exposeFunction('__demokitClip', (i, at) => { const file = clipFiles.get(current[i]); if (file) recorder.clip(file, at); });
}

let presenterStopped = false;
for (let si = startAt; si < segments.length && !closed && !presenterStopped && !failed; si++) {
  const seg = segments[si];
  if (seg.url && page.url() !== seg.url) { log('navigate', `segment ${si + 1}: ${seg.url}`); await page.goto(seg.url); }
  await settle();
  await page.evaluate(overlay);
  const audio = await evalSafe(() => window.DemoKit.status().audio);
  if (audio === 'locked' && !rehearse && !record) {
    if (si === startAt) {
      await page.evaluate(([t, s]) => window.DemoKit.ready(t, s), [plan.app || 'Live demo', plan.subtitle || '']);
      if (flag('--wait-start') && !rehearse) {
        log('waiting', 'Waiting for the presenter to click "Start demo" in the browser...');
        while (!closed && (await evalSafe(() => window.DemoKit.status().state)) !== 'ready') await sleep(300);
      } else { await sleep(1200); await page.locator('#demokit-start').click(); }
    } else {
      await page.evaluate(() => window.DemoKit.unlock());
      await page.locator('#demokit-unlock').click().catch(() => {});
    }
  }
  current = seg.steps || [];
  if (record) await recorder.begin();
  await page.evaluate(([s, o]) => window.DemoKit.start(s, o), [seg.steps || [], opts]);
  let lastIndex = -1, lastWarnings = [];
  while (!closed) {
    const st = await evalSafe(() => window.DemoKit && window.DemoKit.status());
    if (!st || st.__error) { log('segment-end', `segment ${si + 1} left the page (navigation)`); break; }
    lastWarnings = st.warnings || [];
    if (st.index !== lastIndex) {
      lastIndex = st.index;
      log('step', `segment ${si + 1} · step ${st.index + 1}/${st.total}: ${st.label}`, { segment: si + 1, step: st.index + 1, total: st.total });
    }
    if (st.state === 'handoff') {
      const step = seg.steps[st.index];
      try { await handoff(step); } catch (e) {
        if (record) allWarnings.push(`segment ${si + 1}: handoff failed on step ${st.index + 1}: ${e.message}`);
        else log('warning', `handoff failed on step ${st.index + 1}: ${e.message}`);
      }
      const r = await evalSafe(() => window.DemoKit && window.DemoKit.resume());
      if (!r || r.__error) { log('segment-end', `segment ${si + 1} continued on a new page`); break; }
    }
    if (['done', 'stopped', 'error'].includes(st.state)) {
      if (st.state === 'stopped') { presenterStopped = true; log('stopped', 'Presenter stopped the demo (Esc).'); }
      if (st.state === 'error') { log('error', `segment ${si + 1}: ${st.error}`); failed = record; }
      break;
    }
    await sleep(300);
  }
  if (record) {
    await recorder.end();
    // Nobody is watching a recording, so say when a page change ended the segment early.
    const shown = lastIndex + 1, all = (seg.steps || []).length;
    if (shown < all && !failed && !closed) allWarnings.push(`segment ${si + 1}: the page changed during step ${shown}, so steps ${shown + 1} to ${all} were not shown`);
  }
  stepsBefore += (seg.steps || []).length;
  allWarnings.push(...lastWarnings.map(w => `segment ${si + 1}: ${w}`));
  await settle();
}

if (shots.length && !closed && !presenterStopped) await saveShots().catch(e => log('warning', `no screenshots: ${e.message}`));
for (const w of allWarnings) log('warning', w);
if (record) {
  const file = join(dirname(planPath), basename(planPath).replace(/\.json$/i, '') + '.mp4');
  try {
    if (failed || closed || presenterStopped) throw new Error('the demo did not finish');
    log('encoding', 'Making the video...');
    const made = await recorder.save(file, opts.rate || 1);
    log('recorded', `Video saved: ${file} (${Math.round(made.seconds)} seconds)`, { file, ...made });
  } catch (e) {
    log('error', `No video was saved: ${e.message}`);
    if (!closed) await ctx.close();
    process.exit(1);
  }
}
log('finished', presenterStopped ? 'Demo stopped.' : 'Demo finished.', { warnings: allWarnings.length });
if (rehearse || !flag('--keep-open')) { if (!closed) await ctx.close(); process.exit(allWarnings.length ? 4 : 0); }
log('open', 'Browser stays open for Q&A. Close the window (or press Ctrl+C) to end.');
while (!closed) await sleep(500);
