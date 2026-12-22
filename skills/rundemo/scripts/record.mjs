// Records a page as an MP4: Chrome's screencast frames, plus narration clips placed where they played. Used by run-demo.mjs --record.
import { execFile, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';

const install = { darwin: 'brew install ffmpeg', win32: 'winget install ffmpeg' }[process.platform] || 'sudo apt install ffmpeg';
export const ffmpegMissing = () => spawnSync('ffmpeg', ['-version']).error
  ? `Recording a video needs ffmpeg. Install it once:\n  ${install}\nThen run this command again.` : null;

export async function createRecorder(page) {
  const dir = mkdtempSync(join(tmpdir(), 'rundemo-rec-'));
  const discard = () => rmSync(dir, { recursive: true, force: true });
  const cdp = await page.context().newCDPSession(page);
  const sections = []; // { start, end, frames: [{ file, at }] }, times in seconds
  const clips = [];
  let section = null, count = 0;
  cdp.on('Page.screencastFrame', e => {
    cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {});
    if (!section) return;
    const file = `f${count++}.jpg`;
    writeFileSync(join(dir, file), Buffer.from(e.data, 'base64'));
    section.frames.push({ file, at: e.metadata.timestamp });
  });

  return {
    discard,
    async begin() {
      // Chrome can take seconds to send its first frame, so each section starts with a picture of its own.
      const file = `f${count++}.jpg`;
      const first = await page.screenshot({ path: join(dir, file), type: 'jpeg', quality: 90 }).catch(() => null);
      const start = Date.now() / 1000;
      section = { start, end: 0, frames: first ? [{ file, at: start }] : [] };
      sections.push(section);
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1920, maxHeight: 1080 });
    },
    async end() {
      if (!section) return;
      section.end = Date.now() / 1000;
      section = null;
      await cdp.send('Page.stopScreencast').catch(() => {});
    },
    clip(file, at) { clips.push({ file, at: at / 1000 }); },
    async save(out, rate) {
      try {
        // Time between sections is left out, so a moment in the video is the sections before it plus the time into its own.
        const list = [], starts = [];
        let seconds = 0, last = null;
        for (const s of sections) {
          if (!s.frames.length) throw new Error('the browser sent no pictures');
          s.frames.forEach((f, i) => {
            const from = i ? Math.max(f.at, s.start) : s.start, to = i + 1 < s.frames.length ? Math.max(s.frames[i + 1].at, s.start) : s.end;
            list.push(`file '${f.file}'`, `duration ${Math.max(0, to - from).toFixed(6)}`);
            last = f.file;
          });
          for (const c of clips) if (c.at >= s.start && c.at <= s.end) starts.push({ ...c, start: seconds + c.at - s.start, left: s.end - c.at });
          seconds += s.end - s.start;
        }
        if (!last) throw new Error('nothing was recorded');
        writeFileSync(join(dir, 'frames.txt'), list.concat(`file '${last}'`).join('\n')); // the last file is named twice, or its duration is ignored

        const args = ['-v', 'error', '-y', '-f', 'concat', '-i', 'frames.txt'], filters = [];
        starts.forEach((c, i) => {
          const name = `c${i}${extname(c.file)}`;
          copyFileSync(c.file, join(dir, name));
          args.push('-i', name);
          // A page change cuts the speech off, so it must not run on into the next section.
          filters.push(`[${i + 1}:a]atempo=${rate},atrim=end=${c.left.toFixed(3)},aresample=48000,adelay=${Math.round(c.start * 1000)}:all=1[a${i}]`);
        });
        filters.push(`[0:v]fps=30,scale=1920:1080:force_original_aspect_ratio=decrease:out_range=tv,pad=1920:1080:-1:-1,format=yuv420p[v]`);
        if (starts.length) filters.push(starts.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${starts.length}:normalize=0,apad[a]`);
        args.push('-filter_complex', filters.join(';'), '-map', '[v]', ...(starts.length ? ['-map', '[a]', '-c:a', 'aac', '-b:a', '160k'] : []),
          '-c:v', 'libx264', '-crf', '20', '-movflags', '+faststart', '-t', seconds.toFixed(3), 'out.mp4');
        await promisify(execFile)('ffmpeg', args, { cwd: dir, maxBuffer: 1 << 26, windowsHide: true });
        copyFileSync(join(dir, 'out.mp4'), out);
        return { seconds, clips: starts.map(c => c.start) };
      } finally { discard(); }
    },
  };
}
