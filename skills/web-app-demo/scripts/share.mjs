#!/usr/bin/env node
// Share demo plans through a web-app-demo share server, and run plans that others shared.
// Only the plan is shared. Cloud voice clips are generated on each person's own machine with their own key.
//
//   node share.mjs login <email> [--code <code>]    sign in: emails a code, then asks for it (or pass it with --code)
//   node share.mjs send <plan.json> [--to a@x.com,b@y.com] [--public]
//   node share.mjs inbox                            list your demos and demos shared with you
//   node share.mjs run <id or link> [runner options]  download a demo and play it with run-demo.mjs
//   node share.mjs logout
//
// Options:
//   --server <url>   the share server (or set WEB_APP_DEMO_SERVER; remembered after login)
//   --yes            skip the confirmation question (only after the user has seen and agreed to what it shows)
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const valueFlags = ['--server', '--to', '--code'];
const flag = n => argv.includes(n);
const opt = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const [cmd, arg] = argv.filter((a, i) => !a.startsWith('--') && !valueFlags.includes(argv[i - 1]));
const die = msg => { console.error(msg); process.exit(1); };

const home = join(homedir(), '.web-app-demo');
const cfgPath = join(home, 'share.json');
let cfg = {};
try { cfg = JSON.parse(readFileSync(cfgPath, 'utf8')); } catch {}
const saveCfg = () => { mkdirSync(home, { recursive: true }); writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), { mode: 0o600 }); };
const origin = u => { try { return new URL(u).origin; } catch { die(`Not a valid server address: ${u}`); } };

let server = opt('--server') || process.env.WEB_APP_DEMO_SERVER || cfg.server;
if (server) server = origin(server);

async function call(method, path, body, base = server) {
  if (!base) die('No share server set. Pass --server <url> or set WEB_APP_DEMO_SERVER.');
  // The saved sign-in is only ever sent to the server it was issued by.
  const headers = cfg.token && base === cfg.server ? { Authorization: `Bearer ${cfg.token}` } : {};
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + '/api' + path, { method, headers, body: body && JSON.stringify(body) })
    .catch(e => die(`Could not reach ${base}: ${e.message}`));
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) die(res.status === 401 ? 'Not signed in. Run: node share.mjs login <email>' : (data && data.message) || `Server error ${res.status}`);
  return data;
}

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(question)).trim(); } finally { rl.close(); }
}
async function confirm(question) {
  if (flag('--yes')) return;
  if (!process.stdin.isTTY) die('Stopped: show the lines above to the user, and run again with --yes once they agree.');
  if (!/^y(es)?$/i.test(await ask(`${question} [y/N] `))) die('Cancelled.');
}

// What a plan touches: the sites it opens, the text it types and the files it uploads.
function describe(plan) {
  const sites = new Set(), typed = [], uploads = [];
  for (const seg of plan.segments || []) {
    if (seg.url) sites.add(seg.url);
    for (const s of seg.steps || []) {
      if (s.action === 'type' && s.value) typed.push(String(s.value));
      if (s.do && s.do.goto) sites.add(s.do.goto);
      if (s.do && s.do.fill) typed.push(String(s.do.fill[1]));
      if (s.do && s.do.upload) uploads.push(String(s.do.upload[1]));
    }
  }
  const steps = (plan.segments || []).reduce((n, s) => n + (s.steps || []).length, 0);
  const lines = [`  Demo:   ${plan.app || 'Untitled demo'} (${steps} steps)`, ...[...sites].map(u => `  Opens:  ${u}`)];
  if (typed.length) lines.push(`  Types:  ${typed.map(t => JSON.stringify(t)).join(', ')}`);
  for (const f of uploads) lines.push(`  Uploads a file from this computer: ${f}`);
  return lines.join('\n');
}

const commands = {
  async login() {
    const email = arg || die('Usage: node share.mjs login <email>');
    let code = opt('--code');
    if (!code) {
      await call('POST', '/auth/request', { email });
      if (!process.stdin.isTTY) return console.log(`A sign-in code was emailed to ${email}. Finish with: node share.mjs login ${email} --code <code>`);
      code = await ask(`Code emailed to ${email}: `);
    }
    const r = await call('POST', '/auth/verify', { email, code });
    cfg = { server, email: r.email, token: r.token };
    saveCfg();
    console.log(`Signed in as ${r.email} on ${server}`);
  },

  async logout() {
    if (cfg.token) await call('POST', '/auth/logout', null, cfg.server);
    rmSync(cfgPath, { force: true });
    console.log('Signed out.');
  },

  async send() {
    if (!arg) die('Usage: node share.mjs send <plan.json> [--to a@x.com,b@y.com] [--public]');
    let plan;
    try { plan = JSON.parse(readFileSync(arg, 'utf8')); } catch (e) { die(`Could not read ${arg}: ${e.message}`); }
    const to = (opt('--to') || '').split(',').map(s => s.trim()).filter(Boolean);
    await call('GET', '/me');
    console.log(`This plan will be uploaded to ${server}:\n${describe(plan)}`);
    console.log(flag('--public') ? '  Anyone with the link will be able to read and run it.' : `  Visible to: you${to.length ? ', ' + to.join(', ') : ' only'}`);
    await confirm('Upload it?');
    const d = await call('POST', '/demos', { plan });
    for (const email of to) await call('POST', `/demos/${d.id}/shares`, { email });
    if (flag('--public')) await call('PATCH', `/demos/${d.id}`, { public: true });
    console.log(`Shared "${d.title}": ${server}/d/${d.id}`);
  },

  async inbox() {
    const { mine, shared } = await call('GET', '/demos');
    const row = d => `  ${d.id}  ${d.title} (${d.steps} steps)${d.mine ? (d.public ? ', public' : '') : `, from ${d.owner}`}`;
    console.log(`My demos:\n${mine.map(row).join('\n') || '  (none)'}\n\nShared with me:\n${shared.map(row).join('\n') || '  (none)'}`);
  },

  async run() {
    if (!arg) die('Usage: node share.mjs run <id or link>');
    const link = /^https?:/.test(arg);
    const base = link ? origin(arg) : server;
    const id = link ? new URL(arg).pathname.split('/').filter(Boolean).pop() : arg;
    const d = await call('GET', `/demos/${encodeURIComponent(id)}`, null, base);
    console.log(`Demo shared by ${d.owner}. It will click and type in your browser, using your sign-ins:\n${describe(d.plan)}`);
    await confirm('Run it?');
    const file = join(home, 'shared', `${d.id}.json`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(d.plan, null, 2));
    const rest = argv.slice(argv.indexOf(arg) + 1).filter((a, i, all) => a !== '--yes' && a !== '--server' && all[i - 1] !== '--server');
    process.exit(spawnSync(process.execPath, [join(here, 'run-demo.mjs'), file, ...rest], { stdio: 'inherit' }).status ?? 1);
  },
};

if (!commands[cmd] || flag('--help')) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 14).map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(commands[cmd] ? 0 : 1);
}
await commands[cmd]();
