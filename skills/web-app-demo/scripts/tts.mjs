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
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.env;

async function call(url, init) {
  const r = await fetch(url, init);
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r;
}

let azureVoices = null; // one lookup per run, shared by every clip
async function azure(text, { voice, lang }) {
  const host = `https://${env.AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices`;
  const auth = { 'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY, 'User-Agent': 'web-app-demo' };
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

// Makes sure every narration line in the plan has a clip on disk. Returns text => file path (or null: use the built-in voice).
export async function ensureAudio(plan, planPath, log = console.log) {
  const tts = plan.options && plan.options.tts;
  if (!tts) return () => null;
  const name = tts.provider || Object.keys(providers).find(p => providers[p].ready());
  const provider = providers[name];
  if (!provider) { log(`No cloud voice: ${name ? `unknown provider "${name}"` : 'set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION, or ELEVENLABS_API_KEY'}. Using the built-in voice.`); return () => null; }
  const o = { voice: tts.voice || '', model: tts.model || '', lang: plan.options.lang || 'en-US' };
  const dir = join(dirname(resolve(planPath)), basename(planPath).replace(/\.json$/i, '') + '.audio');
  const fileFor = text => join(dir, createHash('sha1').update([name, o.voice, o.model, o.lang, text].join('|')).digest('hex').slice(0, 16) + '.mp3');
  const segments = plan.segments || [{ steps: plan.steps || [] }];
  const lines = [...new Set(segments.flatMap(s => s.steps || []).map(s => s.say).filter(Boolean))];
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
