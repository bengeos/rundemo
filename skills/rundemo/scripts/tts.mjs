#!/usr/bin/env node
// Narration audio from a cloud voice (Azure Speech or ElevenLabs), generated before the demo so nothing lags live.
//
//   node tts.mjs <plan.json>      generate the clips now (run-demo.mjs also does this when it starts)
//
// Turn it on in the plan:   "options": { "tts": { "provider": "azure", "voice": "am-ET-MekdesNeural" } }
//   provider   "azure" or "elevenlabs" (default: whichever has a key set)
//   voice      Azure voice name, or ElevenLabs voice id (default: Azure picks one for options.lang)
//   model      ElevenLabs only (default "eleven_v4")
// Keys come from the environment, never from the plan:
//   azure        AZURE_SPEECH_KEY and AZURE_SPEECH_REGION
//   elevenlabs   ELEVENLABS_API_KEY
// Clips are saved next to the plan in <plan name>.audio/ and reused until the text or voice changes.
// The narration text is sent to the provider you choose.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const env = process.env;

async function call(url, init) {
  const r = await fetch(url, init);
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r;
}

let azureVoices = null; // one lookup per run, shared by every clip
async function azure(text, { voice, lang }) {
  const host = `https://${env.AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices`;
  const auth = { 'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY, 'User-Agent': 'rundemo' };
  if (!voice) {
    azureVoices ??= call(`${host}/voices/list`, { headers: auth }).then(r => r.json());
    const match = (await azureVoices).find(v => v.Locale === lang);
    if (!match) throw new Error(`Azure has no voice for ${lang}. Set options.tts.voice.`);
    voice = match.ShortName;
  }
  const xml = text.replace(/[<>&'"]/g, c => `&#${c.charCodeAt(0)};`);
  const r = await call(`${host}/v1`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'audio-24khz-96kbitrate-mono-mp3' },
    body: `<speak version='1.0' xml:lang='${lang}'><voice name='${voice}'>${xml}</voice></speak>`,
  });
  return Buffer.from(await r.arrayBuffer());
}

async function elevenlabs(text, { voice, model, lang }) {
  const r = await call(`https://api.elevenlabs.io/v1/text-to-speech/${voice || 'JBFqnCBsd6RMkjVDRZzb'}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: model || 'eleven_v4', language_code: lang.split('-')[0] }),
  });
  return Buffer.from(await r.arrayBuffer());
}

const providers = {
  azure: { speak: azure, ready: () => env.AZURE_SPEECH_KEY && env.AZURE_SPEECH_REGION, needs: 'AZURE_SPEECH_KEY and AZURE_SPEECH_REGION' },
  elevenlabs: { speak: elevenlabs, ready: () => env.ELEVENLABS_API_KEY, needs: 'ELEVENLABS_API_KEY' },
};

// Windows: the text, file, voice and language come in as environment variables, so none of them is read as code.
const windowsSpeak = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$all = @($s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo })
$v = $null
if ($env:RUNDEMO_VOICE) { $v = $all | Where-Object { $_.Name.StartsWith($env:RUNDEMO_VOICE) } | Select-Object -First 1 }
if (-not $v) { $v = $all | Where-Object { $_.Culture.Name -eq $env:RUNDEMO_LANG } | Select-Object -First 1 }
if (-not $v) { $v = $all | Where-Object { $_.Culture.Name.Split('-')[0] -eq $env:RUNDEMO_LANG.Split('-')[0] } | Select-Object -First 1 }
if (-not $v) { throw 'no voice for this language' }
$s.SelectVoice($v.Name)
$s.SetOutputToWaveFile($env:RUNDEMO_OUT)
$s.Speak([IO.File]::ReadAllText($env:RUNDEMO_TEXT))
$s.Dispose()`;

// Speaks one line into a WAV file with the computer's own voice. name: the voice the browser would use, if known.
export async function computerSpeak(text, { name, lang }, outFile) {
  const input = outFile + '.txt', part = outFile + '.part.wav';
  writeFileSync(input, text);
  try {
    if (process.platform === 'darwin') {
      if (!name) throw new Error(`no voice for ${lang}`);
      await exec('say', ['-v', name, '-f', input, '-o', part, '--data-format=LEI16@22050']);
    } else if (process.platform === 'win32') {
      // The browser says "Microsoft David - English (United States)", Windows says "Microsoft David Desktop".
      const vars = { RUNDEMO_TEXT: input, RUNDEMO_OUT: part, RUNDEMO_LANG: lang, RUNDEMO_VOICE: (name || '').split(' ').slice(0, 2).join(' ') };
      await exec('powershell', ['-NoProfile', '-NonInteractive', '-Command', windowsSpeak], { env: { ...env, ...vars }, windowsHide: true });
    } else {
      const speak = voice => exec('espeak-ng', ['-v', voice, '-w', part, '-f', input]);
      await speak(lang.toLowerCase()).catch(e => { if (e.code === 'ENOENT') throw new Error('espeak-ng is not installed'); return speak(lang.toLowerCase().split('-')[0]); });
    }
    // Under about 0.2 seconds: the voice can't read this text, such as Amharic with an English voice.
    if (statSync(part).size < 10000) throw new Error(`the ${lang} voice can't read "${text.slice(0, 40)}"`);
    renameSync(part, outFile);
  } finally { rmSync(input, { force: true }); rmSync(part, { force: true }); }
}

// Makes sure every narration line in the plan has a clip on disk. Returns text => file path (or null: use the built-in voice).
// With computerVoice ({ name }, for a recording), lines without a cloud clip get one in the computer's own voice.
export async function ensureAudio(plan, planPath, log = console.log, computerVoice = null) {
  const cloud = await cloudAudio(plan, planPath, log);
  if (!computerVoice) return cloud;
  const lang = (plan.options && plan.options.lang) || 'en-US', name = computerVoice.name;
  const dir = audioDir(planPath);
  const fileFor = text => join(dir, createHash('sha1').update(['computer', process.platform, name, lang, text].join('|')).digest('hex').slice(0, 16) + '.wav');
  const mine = narration(plan).filter(t => !cloud(t));
  let failed = 0;
  if (mine.length) mkdirSync(dir, { recursive: true });
  for (const t of mine) if (!existsSync(fileFor(t))) {
    try { await computerSpeak(t, { name, lang }, fileFor(t)); }
    catch (e) { if (!failed++) log(`The computer's voice failed: ${e.message}`); }
  }
  if (failed) log(`${failed} line(s) have no voice and will be captions only.`);
  return text => cloud(text) || (existsSync(fileFor(text)) ? fileFor(text) : null);
}

const audioDir = planPath => join(dirname(resolve(planPath)), basename(planPath).replace(/\.json$/i, '') + '.audio');
const narration = plan => [...new Set((plan.segments || [{ steps: plan.steps || [] }]).flatMap(s => s.steps || []).map(s => s.say).filter(Boolean))];

async function cloudAudio(plan, planPath, log) {
  const tts = plan.options && plan.options.tts;
  if (!tts) return () => null;
  const name = tts.provider || Object.keys(providers).find(p => providers[p].ready());
  const provider = providers[name];
  if (!provider) { log(`No cloud voice: ${name ? `unknown provider "${name}"` : 'set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION, or ELEVENLABS_API_KEY'}. Using the built-in voice.`); return () => null; }
  const o = { voice: tts.voice || '', model: tts.model || '', lang: plan.options.lang || 'en-US' };
  const dir = audioDir(planPath);
  const fileFor = text => join(dir, createHash('sha1').update([name, o.voice, o.model, o.lang, text].join('|')).digest('hex').slice(0, 16) + '.mp3');
  const lines = narration(plan);
  const todo = lines.filter(t => !existsSync(fileFor(t)));
  if (todo.length && !provider.ready()) { log(`No cloud voice: set ${provider.needs}. Using the built-in voice.`); return () => null; }
  if (todo.length) {
    mkdirSync(dir, { recursive: true });
    log(`Generating ${todo.length} clip(s) with ${name}...`);
    let failed = 0;
    const next = async () => { // four at a time
      for (let t; (t = todo.shift());) {
        try { writeFileSync(fileFor(t), await provider.speak(t, o)); }
        catch (e) { if (!failed++) log(`Audio failed: ${e.message}`); }
      }
    };
    await Promise.all([next(), next(), next(), next()]);
    if (failed) log(`${failed} clip(s) failed. Those lines use the built-in voice.`);
  }
  log(`Audio ready: ${lines.filter(t => existsSync(fileFor(t))).length}/${lines.length} clips in ${dir}`);
  return text => (existsSync(fileFor(text)) ? fileFor(text) : null);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const planPath = process.argv[2];
  if (!planPath) { console.error('Usage: node tts.mjs <plan.json>'); process.exit(1); }
  const plan = JSON.parse(readFileSync(planPath, 'utf8'));
  if (!(plan.options && plan.options.tts)) { console.error('This plan has no options.tts. Add e.g. "tts": {"provider": "azure"} to its options.'); process.exit(1); }
  await ensureAudio(plan, planPath);
}
