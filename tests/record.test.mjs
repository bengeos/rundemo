import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '../skills/rundemo/scripts/node_modules/playwright-core/index.mjs';
import { createRecorder } from '../skills/rundemo/scripts/record.mjs';
import { probe, sounds } from './media.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'rundemo-test-'));
const tone = join(dir, 'tone.wav');
let browser, page;
before(async () => {
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', tone]);
  browser = await chromium.launch({ channel: 'chrome' });
  page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.setContent('<style>@keyframes m{to{margin-left:900px}}p{animation:m 2s infinite}</style><p>moving</p>');
  // The recorder's temporary folders go here, away from other tests running at the same time.
  const own = join(dir, 'tmp'); mkdirSync(own);
  process.env.TMPDIR = process.env.TEMP = process.env.TMP = own;
});
after(() => browser.close());

async function record(rate) {
  const recorder = await createRecorder(page), out = join(dir, `out-${rate}.mp4`);
  for (let i = 0; i < 2; i++) {
    if (i) await sleep(3000);
    await recorder.begin();
    await sleep(500);
    recorder.clip(tone, Date.now());
    await sleep(1500);
    await recorder.end();
  }
  return { out, ...await recorder.save(out, rate) };
}

test('two sections become one video, without the time between them', async () => {
  const { out, seconds, clips } = await record(1);
  const { video, audio, seconds: real } = probe(out);
  assert.deepEqual([video.width, video.height, video.codec_name, video.pix_fmt, audio.codec_name], [1920, 1080, 'h264', 'yuv420p', 'aac']);
  assert.ok(Math.abs(real - 4) < 0.4, `${real} seconds`);
  assert.ok(Math.abs(real - seconds) < 0.2);
  const heard = sounds(out);
  assert.equal(heard.length, 2, `heard ${JSON.stringify(heard)}, reported ${clips}, ${real} seconds`);
  heard.forEach(([start], i) => assert.ok(Math.abs(start - clips[i]) < 0.3, `sound at ${start}, reported ${clips[i]}`));
  assert.deepEqual(readdirSync(tmpdir()), []);
});

test('a faster rate shortens the speech', async () => {
  const { out, clips } = await record(1.5), heard = sounds(out);
  assert.equal(heard.length, 2, `heard ${JSON.stringify(heard)}, reported ${clips}`);
  for (const [start, end] of heard) assert.ok(Math.abs(end - start - 0.67) < 0.15, `${end - start} seconds`);
});

test('speech stops where its section ends', async () => {
  const recorder = await createRecorder(page), out = join(dir, 'cut.mp4');
  await recorder.begin(); await sleep(500); recorder.clip(tone, Date.now()); await sleep(500); await recorder.end();
  await recorder.begin(); await sleep(1500); await recorder.end();
  await recorder.save(out, 1);
  const heard = sounds(out);
  assert.equal(heard.length, 1);
  assert.ok(Math.abs(heard[0][1] - 1) < 0.2, `speech ended at ${heard[0][1]}`);
});

test('a section is kept when the browser is slow to send pictures', async () => {
  const silent = { context: () => ({ newCDPSession: async () => ({ on() {}, send: async () => {} }) }), screenshot: o => page.screenshot(o) };
  const recorder = await createRecorder(silent), out = join(dir, 'slow.mp4');
  await recorder.begin(); recorder.clip(tone, Date.now()); await sleep(1500); await recorder.end();
  await recorder.save(out, 1);
  assert.ok(Math.abs(probe(out).seconds - 1.5) < 0.2);
  assert.equal(sounds(out).length, 1);
});
