import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { computerSpeak, ensureAudio } from '../skills/rundemo/scripts/tts.mjs';

const name = process.platform === 'darwin' ? 'Samantha' : null;
const temp = () => mkdtempSync(join(tmpdir(), 'rundemo-test-'));
const planWith = (say, options = {}) => ({ options, segments: [{ steps: [{ say }] }] });

for (const [what, text] of [
  ['quotes and shell characters', `Say "hi" to $(touch pwned) & 'you'`],
  ['a leading dash', '-v is a flag'],
]) test(`the computer speaks text with ${what}`, async () => {
  const out = join(temp(), 'line.wav');
  await computerSpeak(text, { name, lang: 'en-US' }, out);
  assert.equal(readFileSync(out).subarray(0, 4).toString(), 'RIFF');
  assert.ok(statSync(out).size > 10000);
  for (const dir of [process.cwd(), dirname(out)]) assert.ok(!existsSync(join(dir, 'pwned')));
});

test('computer voice clips are saved next to the plan and reused', async () => {
  const planPath = join(temp(), 'my plan.json'), plan = planWith('Hello there.');
  const first = (await ensureAudio(plan, planPath, () => {}, { name }))('Hello there.');
  assert.ok(first.endsWith('.wav'));
  assert.equal(dirname(first), planPath.replace(/\.json$/, '.audio'));
  const made = statSync(first).mtimeMs;
  assert.equal((await ensureAudio(plan, planPath, () => {}, { name }))('Hello there.'), first);
  assert.equal(statSync(first).mtimeMs, made);
});

test('a language with no voice gets captions only, and says so', async () => {
  const said = [];
  const clip = await ensureAudio(planWith('Hello.', { lang: 'xx-XX' }), join(temp(), 'p.json'), m => said.push(m), { name: null });
  assert.equal(clip('Hello.'), null);
  assert.match(said.join('\n'), /captions only/);
});

test('text the voice cannot read gets captions only, and says so', { skip: process.platform === 'linux' && 'espeak-ng names the letters instead' }, async () => {
  const said = [], text = 'ሰላም እንዴት ናችሁ';
  const clip = await ensureAudio(planWith(text), join(temp(), 'p.json'), m => said.push(m), { name });
  assert.equal(clip(text), null);
  assert.match(said.join('\n'), /captions only/);
});

test('a live demo makes no computer voice clips', async () => {
  const planPath = join(temp(), 'p.json');
  const clip = await ensureAudio(planWith('Hello.'), planPath, () => {});
  assert.equal(clip('Hello.'), null);
  assert.ok(!existsSync(planPath.replace(/\.json$/, '.audio')));
});
