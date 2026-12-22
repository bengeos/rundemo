# Record a demo as a video

**Status:** waiting for approval · **Target version:** 1.7.0

## What and why

RunDemo can only perform a demo live. The user wants the skill to also produce a video of it, recorded in the background, with the narration included.

Who will watch the videos hasn't been said. The design therefore covers both a free computer voice and a cloud voice.

## Goals

- `node scripts/run-demo.mjs plan.json --record` plays the plan in headless Chrome and saves `<plan name>.mp4` next to it.
- The video contains the captions, spotlight, tooltips, cursor, cards and spoken narration.
- Works on macOS, Windows and Linux.
- Nothing plays through the speakers, and no window opens.

## Not included

- Inject mode: the skill doesn't control the browser there.
- Video editing, background music, custom sizes or formats.
- Uploading videos with `rundemo push`.
- Recording faster than real time. A 3-minute demo takes about 3 minutes, plus preparation and encoding.

## Approaches

1. **Create the narration as files and add them to the video (picked by the user).** Works in the background and picks up no other sound. Each system needs its own voice command.
2. **Record the computer's sound output.** Captures the browser's actual speech, but plays out loud, picks up other sounds, and needs extra permissions or an audio driver.
3. **Playwright's built-in recorder.** Silent, with little control over quality. Dropped.

## How it works

**Voice.** Clips are prepared before recording starts, in this order:

1. The plan's cloud voice (`options.tts`), as today.
2. The computer's own voice:

   | System | Command |
   |---|---|
   | macOS | `say` |
   | Windows | Windows speech, through PowerShell |
   | Linux | `espeak-ng` |

   It follows the plan's `voice` and `lang`. On macOS it uses the voice the browser would pick, so it matches the live demo.
3. Captions only, if there is no voice for the language. The runner says so clearly.

Computer voice clips are cached in `<plan name>.audio/`, like cloud clips. Narration text is passed as data (a file or standard input), never built into a shell command, because plans can come from other people.

**Playing.** Clips use the existing `step.audio` path in DemoKit, so each step still lasts as long as its narration. Chrome's sound stays muted. A line without a clip shows its caption for the estimated reading time and is not spoken aloud.

**Picture.** Frames come from Chrome's screencast at 1920×1080, with their timestamps, into a temporary folder that is always deleted afterwards.

**Combining.** DemoKit reports when each clip starts. `ffmpeg` places the clips at those times, applies the plan's `rate`, and writes H.264 video with AAC sound at 30 frames a second.

## Behaviour (my calls)

- `manual` pace is played as `auto`, because nobody is there to press a key.
- The "Start demo" card is skipped. The plan's own title card opens the video.
- Waiting for a page to load between segments is cut out.
- `ffmpeg` is checked before anything runs. If it's missing, the runner prints the install command for that system and exits with code 2.
- Missing elements are reported as warnings with exit code 4, as in a rehearsal. The video is still saved.
- If the demo stops with an error, no video is saved and an existing one is left alone.
- `--record` can't be combined with `--rehearse`, `--wait-start` or `--keep-open`.
- Recording performs every action for real. The skill tells the agent to rehearse, reset the app's data, then record.
- It uses the normal demo profile, so sign-ins carry over. Any other demo window must be closed.

## Files

- `scripts/run-demo.mjs`: the `--record` option.
- `scripts/record.mjs` (new): frames and `ffmpeg`.
- `scripts/tts.mjs`: the computer voice.
- `scripts/demo-overlay.js`: report clip starts; stay silent when a line has no clip.
- `SKILL.md`, `README.md`, `references/steps.md`: how to ask for and make a video.
- Version 1.7.0 in `VERSION`, `demo-overlay.js` and `SKILL.md`.
- `.github/workflows/ci.yml`: the recording test.

## How we'll know it works

A small two-page test demo is recorded on macOS, Windows and Linux in GitHub's checks. Each run must produce an MP4 that:

- is 1920×1080 and about as long as the demo;
- has a sound track that is not silent, with speech starting within 0.3 seconds of each reported start;
- continues correctly across a page load.

On the user's Mac we also check by eye and ear, confirm that a saved sign-in carries over, and confirm that a live demo behaves as before.

## Known limits

- Tested so far, on one Mac only: headless recording of a simple page, and adding `say` clips to it. Windows, Linux, saved sign-ins and multi-page recording are untested.
- A heavy app may record less smoothly.
- Pop-up windows and new tabs are not recorded.
- `espeak-ng` sounds robotic. For customer-facing videos, use a cloud voice.
