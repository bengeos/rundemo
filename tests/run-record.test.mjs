import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probe, sounds } from './media.mjs';

const runner = fileURLToPath(new URL('../skills/rundemo/scripts/run-demo.mjs', import.meta.url));
const pages = {
  '/': '<title>One</title><h1>Orders</h1><button id="add" onclick="this.textContent=\'Added\'">Add</button><input id="name"><a id="next" href="/two">Reports</a>',
  // Lists no voices for the first 5 seconds, like Chrome on a busy computer.
  '/busy': '<h1>Busy</h1><script>{ const all = speechSynthesis.getVoices.bind(speechSynthesis), opened = Date.now(); speechSynthesis.getVoices = () => Date.now() - opened < 5000 ? [] : all(); }</script>',
  '/two': '<title>Two</title><h1 id="chart">Reports</h1>',
};
let server, site;
before(async () => {
  server = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(pages[q.url] || ''); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  site = `http://127.0.0.1:${server.address().port}/`;
});
after(() => server.close());

function setUp(plan) {
  const dir = join(mkdtempSync(join(tmpdir(), 'rundemo-test-')), "it's a demo");
  mkdirSync(dir);
  const file = join(dir, 'plan.json');
  writeFileSync(file, JSON.stringify(plan));
  return { file, video: join(dir, 'plan.mp4'), profile: join(dir, 'profile') };
}
function run({ file, profile }, flags = ['--record'], env = process.env) {
  return new Promise(res => {
    const p = spawn(process.execPath, [runner, file, '--json', '--profile', profile, ...flags], { env });
    let out = '';
    p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
    p.on('close', code => res({ code, out, events: out.split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l)) }));
  });
}

describe('--record', { concurrency: 3 }, () => {
  test('records a narrated demo across a page load', async () => {
    const demo = setUp({ app: 'Shop', options: { pace: 'manual' }, segments: [
      { url: site, steps: [
        { card: 'Shop', say: 'Welcome to the shop.' },
        { target: '#add', action: 'click', say: 'Add an order here.' },
        { target: '#name', action: 'type', value: 'Coffee' },
        { target: '#next', action: 'agent', do: { click: '#next' }, say: 'Now the reports.' },
      ] },
      { steps: [{ target: '#chart', say: 'Here are your numbers.' }] },
    ] });
    const { code, out, events } = await run(demo);
    assert.equal(code, 0, out);
    const { video, audio, seconds } = probe(demo.video);
    assert.deepEqual([video.width, video.height, audio.codec_name], [1920, 1080, 'aac']);
    const recorded = events.find(e => e.ev === 'recorded');
    assert.equal(recorded.file, demo.video);
    assert.ok(Math.abs(recorded.seconds - seconds) < 0.5);
    assert.equal(recorded.clips.length, 4);
    const heard = sounds(demo.video);
    for (const at of recorded.clips) assert.ok(heard.some(([start]) => Math.abs(start - at) < 0.3), `no speech at ${at}: ${JSON.stringify(heard)}`);
  });

  test('waits for the voices of a busy computer', async () => {
    const demo = setUp({ segments: [{ url: site + 'busy', steps: [{ say: 'Hello there.' }] }] });
    const { code, out } = await run(demo);
    assert.equal(code, 0, out);
    assert.ok(probe(demo.video).audio, out);
  });

  test('a muted plan makes a video without a sound track', async () => {
    const demo = setUp({ options: { muted: true }, segments: [{ url: site, steps: [{ target: '#add', say: 'Add.' }] }] });
    const { code, out } = await run(demo);
    assert.equal(code, 0, out);
    assert.equal(probe(demo.video).audio, undefined);
  });

  test('a missing element is a warning, and the video is still saved', async () => {
    const demo = setUp({ segments: [{ url: site, steps: [{ target: '#nope', timeout: 300 }, { target: '#add' }] }] });
    const { code, out } = await run(demo);
    assert.equal(code, 4, out);
    assert.ok(existsSync(demo.video));
  });

  test('an action that fails is a warning', async () => {
    const demo = setUp({ segments: [{ url: site, steps: [{ target: '#name', action: 'agent', do: { upload: ['#name', 'nothing.txt'] } }] }] });
    const { code, out } = await run(demo);
    assert.equal(code, 4, out);
    assert.match(out, /handoff failed on step 1/);
  });

  test('steps lost to a page change are a warning', async () => {
    const demo = setUp({ segments: [{ url: site, steps: [{ target: '#next', action: 'click' }, { target: '#add' }, { target: '#name' }] }] });
    const { code, out } = await run(demo);
    assert.equal(code, 4, out);
    assert.match(out, /steps 2 to 3 were not shown/);
  });

  test('a page that crashes saves no video', async () => {
    const demo = setUp({ segments: [{ url: site, steps: [{ action: 'agent', do: { goto: 'chrome://crash' } }, { target: '#add' }] }] });
    const { code, out } = await run(demo);
    assert.equal(code, 1, out);
    assert.ok(!existsSync(demo.video));
  });

  test('a demo that fails leaves an earlier video alone', async () => {
    const demo = setUp({ segments: [{ url: site, steps: [{ target: '#nope', timeout: 300, required: true }] }, { url: site + 'two', steps: [] }] });
    writeFileSync(demo.video, 'old');
    const { code, out } = await run(demo);
    assert.equal(code, 1, out);
    assert.match(out, /No video was saved/);
    assert.equal(readFileSync(demo.video, 'utf8'), 'old');
  });

  test('options for a live demo or a rehearsal are refused', async () => {
    for (const other of ['--rehearse', '--wait-start', '--keep-open']) {
      const demo = setUp({ segments: [] });
      const { code, out } = await run(demo, ['--record', other]);
      assert.equal(code, 1);
      assert.match(out, new RegExp(`--record can't be used with ${other}`));
      assert.ok(!existsSync(demo.profile));
    }
  });

  test('without ffmpeg it says how to install it', async () => {
    const demo = setUp({ segments: [] });
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^path$/i.test(k)));
    const { code, out } = await run(demo, ['--record'], { ...env, PATH: tmpdir() });
    assert.equal(code, 2);
    assert.match(out, /install ffmpeg/);
    assert.ok(!existsSync(demo.profile));
  });
});
