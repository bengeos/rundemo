// What a finished video really contains, read with ffprobe and ffmpeg.
import { execFileSync, spawnSync } from 'node:child_process';

export function probe(file) {
  const { streams, format } = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]));
  return { video: streams.find(s => s.codec_type === 'video'), audio: streams.find(s => s.codec_type === 'audio'), seconds: Number(format.duration) };
}

// The stretches of sound, in seconds: [[start, end], ...]
export function sounds(file) {
  const out = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-vn', '-af', 'silencedetect=n=-40dB:d=0.35', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const list = [];
  let from = 0;
  for (const [, what, at] of out.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    if (what === 'end') from = Number(at);
    else { if (Number(at) - from > 0.05) list.push([from, Number(at)]); from = null; }
  }
  const end = probe(file).seconds;
  if (from !== null && end - from > 0.05) list.push([from, end]);
  return list;
}
