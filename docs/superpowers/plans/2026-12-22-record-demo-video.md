# Record a Demo Video Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `node scripts/run-demo.mjs plan.json --record` saves a narrated 1920×1080 MP4 of the demo, in the background.

**Architecture:** Narration is made into files first (cloud voice, else the computer's voice) and played through DemoKit's existing `step.audio`. The runner captures Chrome screencast frames while DemoKit reports when each clip starts. `ffmpeg` joins frames and clips.

**Tech Stack:** Node 18+ (no new npm packages), playwright-core, ffmpeg, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-22-record-demo-video-design.md`

## Global Constraints

- Works on macOS, Windows and Linux. No window opens and nothing plays through the speakers.
- Output: `<plan name>.mp4` next to the plan, 1920×1080, 30 fps, H.264 (`yuv420p`), AAC.
- Narration text goes to voice commands by file or stdin, never inside a command string. Use `spawn`/`execFile` without a shell.
- A live demo and `--rehearse` behave exactly as before.
- Version `1.7.0` in `VERSION`, `demo-overlay.js` and `SKILL.md`.
- Commits have no AI attribution. Work on a new branch, `record-demo-video`, from up-to-date `origin/main`.
- Local setup: `npm install --no-save --no-package-lock --prefix skills/rundemo/scripts playwright-core`.

## Review Focus

- Narration containing quotes, `$(…)`, a leading `-`, or Amharic: spoken or captioned, never executed (Task 1).
- A plan in a folder with spaces and an apostrophe: records normally (Task 3).
- A demo that fails when an older video exists: the older video is unchanged (Task 3).
- A plan with no narration, or `muted: true`: a video with no sound track, not an `ffmpeg` error (Task 3).
- A plan with `rate: 1.5`: speech in the video is sped up and lines don't overlap (Task 2).

---

### Task 1: Computer voice clips

**Files:** Modify `skills/rundemo/scripts/tts.mjs`; test `tests/tts.test.mjs`

**Interfaces:**
- Produces: `ensureAudio(plan, planPath, log, computerVoice)`. `computerVoice` is optional: `{ name: string|null }`, the voice the browser would pick. When given, every line without a cloud clip gets a computer voice clip. Still returns `text => path | null`. Without the fourth argument nothing changes.
- Produces: `computerSpeak(text, { name, lang }, outFile): Promise<void>`, which writes a WAV file and rejects if there is no voice for `lang`.

- [ ] **Step 1: Write the failing tests**
  - `computerSpeak` with `Say "hi" to $(touch pwned) & 'you'`, and with `-v is a flag`: each file starts with `RIFF`, is over 10,000 bytes, and no `pwned` file exists. On macOS pass `name: 'Samantha'`; elsewhere `null`.
  - `ensureAudio` with `{name}` returns a `.wav` path in `<plan>.audio/`; a second call leaves its `mtimeMs` unchanged.
  - `ensureAudio` with `lang: 'xx-XX'` and `name: null` returns `null` for the line, and the log contains `captions only`.
  - `ensureAudio` with no fourth argument and no `options.tts` returns `null` and creates no folder.
- [ ] **Step 2:** Run `node --test tests/tts.test.mjs`. Expected: FAIL, `computerSpeak` is not exported.
- [ ] **Step 3: Implement**
  - macOS: `say -v <name> -f <text file> -o <out> --data-format=LEI16@22050`. Reject if `name` is null.
  - Windows: `powershell -NoProfile -NonInteractive -Command <constant script>` using `System.Speech.Synthesis.SpeechSynthesizer`. Pass text file (UTF-8), output, voice and language as environment variables. Choose an installed voice whose name starts with the first two words of `name` (`Microsoft David`), else one matching `lang`, else the same base language, else exit 1.
  - Linux: `espeak-ng -v <lang lowercased> -w <out> -f <text file>`, then retry with the base language.
  - Write to a temporary name and rename, so a failed clip is never cached. The cache key covers platform, name, lang and text. Run one at a time.
- [ ] **Step 4:** Run the test again. Expected: PASS.
- [ ] **Step 5:** Commit with the spec and plan: `Make narration clips with the computer's own voice`

### Task 2: Capture and combine

**Files:** Create `skills/rundemo/scripts/record.mjs`; test `tests/record.test.mjs`

**Interfaces:**
- Produces: `ffmpegMissing(): string | null`, the message with the install command (`brew install ffmpeg` / `winget install ffmpeg` / `sudo apt install ffmpeg`).
- Produces: `createRecorder(page): Promise<Recorder>` with
  - `begin(): Promise<void>` and `end(): Promise<void>`: one recorded section per segment; time between sections is cut;
  - `clip(file: string, at: number): void`: `at` is epoch milliseconds;
  - `save(out: string, rate: number): Promise<{ seconds: number, clips: number[] }>`: `clips` are start times in the video, in seconds;
  - `discard(): void`: deletes temporary files; safe to call twice.

- [ ] **Step 1: Write the failing test.** Record a headless page with a moving element for two 2-second sections, 3 seconds apart, with a 1-second generated tone at 0.5 s into each. Save with `rate` 1. Assert with `ffprobe`: 1920×1080, H.264 and AAC, duration 4 ± 0.4 s; `silencedetect` finds sound starting within 0.3 s of each value in `clips`; the temporary folder is gone. Repeat with `rate` 1.5: each tone lasts 0.67 ± 0.15 s.
- [ ] **Step 2:** Run `node --test tests/record.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement**
  - Frames: CDP `Page.startScreencast` (JPEG, quality 90, 1920×1080), acknowledging each frame. Write to a `mkdtemp` folder with `metadata.timestamp`.
  - Timeline: a section's first frame starts at the section start; each frame lasts until the next, and the last until the section end. A clip's video time is earlier sections' total length plus `at` minus its section start.
  - Copy clips into the temporary folder as `c0.wav`, `c1.mp3`… and run `ffmpeg` there with relative names, which avoids path quoting and Windows' command length limit.
  - Frames use the concat demuxer; clips use `atempo=<rate>`, `adelay`, `amix=normalize=0` and `apad`, cut to the video length. No clips: no audio track.
  - Encode to the temporary folder, then copy to `out` only on success. `save` always discards.
- [ ] **Step 4:** Run the test again. Expected: PASS.
- [ ] **Step 5:** Commit: `Capture a page and its narration as an MP4`

### Task 3: The `--record` option

**Files:** Modify `skills/rundemo/scripts/run-demo.mjs`, `skills/rundemo/scripts/demo-overlay.js`; test `tests/run-record.test.mjs`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces in DemoKit: `pickedVoice(lang, voice): string | null`; option `clipsOnly` (a line without a clip waits its estimated time and is not spoken); a call to `window.__demokitClip(stepIndex, Date.now())`, if it exists, when a clip starts playing.
- Produces: a `recorded` event `{ file, seconds, clips }` in `--json` output.

- [ ] **Step 1: Write the failing tests.** Serve two small pages from a local HTTP server and use a fresh `--profile`. The plan has two segments, a title card, a click, typing, and a handoff click that loads page two. Put it in a folder named `it's a demo`.
  - `--record --json` exits 0 and creates the MP4: 1920×1080, length within 0.5 s of `seconds`, one `clips` entry per narrated line, and sound starting within 0.3 s of each.
  - `muted: true`: exits 0, no audio stream.
  - A missing optional target: exits 4 and the video exists.
  - A missing `required` target with an existing `<plan>.mp4` containing `old`: exits 1 and the file still contains `old`.
  - `--record --rehearse`: exits 1 with a message, no browser opened. With `PATH` lacking `ffmpeg`: exits 2 and prints the install command.
- [ ] **Step 2:** Run `node --test tests/run-record.test.mjs`. Expected: FAIL, no MP4.
- [ ] **Step 3: Implement**
  - Reject `--record` with `--rehearse`, `--wait-start` or `--keep-open`, then check `ffmpeg`, both before launching.
  - Launch headless with a 1920×1080 viewport and `bypassCSP`, and keep Chrome's `--mute-audio`.
  - Open the first segment's page, inject DemoKit and poll `pickedVoice` for up to 3 s (voices load late, and never on `about:blank`). Then make the clips. Skip both when `muted`.
  - Use `audio/wav` or `audio/mpeg` in the data URL, by extension.
  - Options for the run: `pace: 'auto'`, `clipsOnly: true`. Skip the ready and unlock cards. Call `begin()` just before `DemoKit.start` and `end()` when the segment ends.
  - On `error`, `stopped` or a closed browser: `discard()` and exit 1. Otherwise save, log `recorded`, and exit 0, or 4 with warnings.
  - Add `--record` to the help comment and extend the number of lines `--help` prints.
- [ ] **Step 4:** Run `node --test tests/`. Expected: all PASS.
- [ ] **Step 5:** Run the example flow with `--rehearse` and as a live demo. Expected: same behaviour and events as before the change.
- [ ] **Step 6:** Commit: `Record a demo as a video with --record`

### Task 4: Instructions, checks and version

**Files:** Modify `skills/rundemo/SKILL.md`, `README.md`, `skills/rundemo/references/steps.md`, `VERSION`, `skills/rundemo/scripts/demo-overlay.js`, `.github/workflows/ci.yml`

- [ ] **Step 1:** SKILL.md: add "record a demo video" to the description, and a "Record a video" section covering the command, one-time `ffmpeg` install, voice order, rehearse → reset data → record, closing other demo windows, real-time length, the exit codes, and checking the video for personal data before sharing. README: a short "Record a video" section with an example request. steps.md: how `voice`, `rate` and `pace` apply to a video.
- [ ] **Step 2:** CI: a `record` job on the three systems. Install playwright-core, `ffmpeg` (plus `espeak-ng` on Linux), then run `node --test tests/`. Add `node --check` for `record.mjs`.
- [ ] **Step 3:** Set the version to 1.7.0. Run `grep -rn '1\.6\.1' VERSION README.md skills`. Expected: no matches.
- [ ] **Step 4:** Record a real app on the user's Mac, using a saved sign-in, and check it by eye and ear.
- [ ] **Step 5:** Commit: `Explain recording a demo, and test it on each system; skill 1.7.0`
- [ ] **Step 6:** Ask the user before pushing. The Windows and Linux claims hold only once the `record` job passes there.
