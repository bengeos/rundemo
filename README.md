# RunDemo

A skill that lets your AI coding agent **present your web app like a person would**. It speaks the narration, spotlights one element at a time, shows tooltips and captions, and moves a visible cursor that clicks and types through your flows. You steer with the keyboard or a presentation clicker.

![A DemoKit spotlight, tooltip and caption over a sample CRM](docs/demo-overlay.png)

Works with Claude Code, OpenAI Codex, Google Antigravity, Cursor, Gemini CLI, GitHub Copilot, Windsurf, OpenCode, Kiro and other agents that support [Agent Skills](https://agentskills.io).

## Quick start

**1. Install** (the installer finds the coding agents on your computer):

```bash
# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/bengeos/rundemo/main/install.sh | bash
```

```powershell
# Windows (PowerShell)
irm https://raw.githubusercontent.com/bengeos/rundemo/main/install.ps1 | iex
```

**2. Restart your agent.**

**3. Ask for a demo** in plain words. Only the URL is required:

> Demo https://staging.my-app.com to new customers. Show sign-up, creating a project and inviting a teammate. About 4 minutes.

Sign in to your app with a test account first; the agent never types passwords.

## How it works

1. **Scan.** The agent reads the pages you want to show and finds the buttons, links and fields.
2. **Plan.** It writes a demo plan: the steps, the narration and the tooltips. The plan is a JSON file you can edit and reuse.
3. **Rehearse.** It runs every step in a few seconds, without narration, to catch anything that doesn't work.
4. **Present.** A title card, then the narrated steps, then a summary card with the key points.

The demo plays inside the browser at its own pace, so it stays smooth in a live meeting. The agent drives the browser in whichever way it can: through its own browser tool if it has one, or by opening a Chrome or Edge window with the included runner script (this needs Node 18+).

## Controls

| Key | Action |
|---|---|
| → or PageDown | Next step, or skip the current line |
| ← or PageUp | Go back one step and hear it again |
| `R` | Replay the current step |
| `.` or `B` | Pause / resume |
| `M` | Mute the voice; captions stay |
| `Esc` | Stop |

Most presentation clickers send PageDown and PageUp, so they work as next and back. Going back narrates a step again without repeating its click or typing.

Ask for a "presenter-paced" demo if you want it to wait for you between steps, for example to take questions.

## Presenting in a meeting

- Share your **screen with system audio**, or people will see captions but hear nothing. In Zoom, tick "Share sound". In Google Meet, share your entire screen and turn on "Also share system audio".
- Join from a second device beforehand and check that you can hear the voice.
- Mute your microphone while the voice speaks.
- Use a test account with sample data.

## Record a video

Ask for a video instead of a live demo:

> Record a 2-minute demo video of https://staging.my-app.com showing how to create a project.

You get an MP4 with the narration, captions and cursor. It's recorded in the background, so no window opens and nothing plays aloud. It takes about as long as the demo itself.

You need [ffmpeg](https://ffmpeg.org) once: `brew install ffmpeg` (macOS), `winget install ffmpeg` (Windows) or `sudo apt install ffmpeg` (Ubuntu, Debian). On Linux, also install `espeak-ng` for the built-in voice. For videos you'll show customers, a cloud voice (below) sounds better.

To share the video, ask the agent to publish the demo to your [RunDemo](https://rundemo.io) account (needs `rundemo` 0.8.0 or later). The video plays on the demo's page and has its own link, which you can open to anyone without sharing the demo. Watch it first: it shows your app as you see it, signed in.

## Voice and languages

Ask for any language ("…in French", "…in Amharic") and the narration, captions and cards are written in it.

By default the voice is your computer's built-in text-to-speech, which needs no setup. Its quality depends on your computer, and some languages have no voice at all. For those, use a cloud voice, or let the captions show while you speak.

### Cloud voice (optional)

For a more natural voice, or a language your computer can't speak, the narration can come from [Azure Speech](https://learn.microsoft.com/azure/ai-services/speech-service/) or [ElevenLabs](https://elevenlabs.io). The audio is generated before the demo and saved next to the plan, so nothing lags while you present.

1. Set a key in your shell (never in a plan file):

   ```bash
   export ELEVENLABS_API_KEY=...
   # or
   export AZURE_SPEECH_KEY=...  AZURE_SPEECH_REGION=eastus
   ```

2. Ask for it: "Demo https://staging.my-app.com in Amharic, with the ElevenLabs voice."

Good to know:

- Your narration text is sent to the provider you choose, and the usage is billed to your account.
- It works when the agent uses the runner script. If a key is missing or a clip fails, the built-in voice takes over.
- To pick a specific voice, tell the agent its name (Azure) or id (ElevenLabs). For Amharic, Azure offers `am-ET-MekdesNeural` and `am-ET-AmehaNeural`.

## Safety and privacy

- The overlay runs only in the page being demoed and sends nothing anywhere. The one exception is the optional cloud voice.
- The agent is told never to type real passwords or card numbers, and not to pay, send messages or delete data unless you ask for that exact action.
- You're still responsible for what's on screen: demo with test data.

## More install options

<details>
<summary>Installer options, other ways to install, and where the skill goes</summary>

| bash | PowerShell | What it does |
|---|---|---|
| `--list` | `-List` | Show known agents and which were detected |
| `--agent claude,codex` | `-Agent claude,codex` | Install only for these agents |
| `--all` | `-All` | Install for every known agent |
| `--project [dir]` | `-Project [dir]` | Install into a project instead of your home folder |
| `--dry-run` | `-DryRun` | Show what would happen without changing anything |
| `--uninstall` | `-Uninstall` | Remove the skill everywhere |
| `--ref v1.4.0` | `-Ref v1.4.0` | Install a specific version |
| `-y` | `-Yes` | Don't ask for confirmation |

```bash
curl -fsSL https://raw.githubusercontent.com/bengeos/rundemo/main/install.sh | bash -s -- --agent claude,codex
```

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/bengeos/rundemo/main/install.ps1))) -Agent claude,codex
```

**Other ways to install**

- Any agent, via the open skills CLI: `npx skills add bengeos/rundemo`
- Claude desktop or web app: download `rundemo.skill` from the [latest release](https://github.com/bengeos/rundemo/releases/latest) and upload it in the Skills section of Claude's settings.
- Manually: copy `skills/rundemo/` into your agent's skills folder.

**Where it gets installed**

| Agent | Installed to |
|---|---|
| Claude Code | `~/.claude/skills/rundemo` |
| OpenAI Codex | `~/.agents/skills/rundemo` (and `~/.codex/skills` if that folder exists) |
| Google Antigravity | `~/.gemini/config/skills/rundemo`, plus the older `~/.gemini/antigravity` folders when present |
| Gemini CLI, Cursor, GitHub Copilot, Windsurf, OpenCode, Amp, Goose, Qwen Code, Cline | `~/.agents/skills/rundemo` |
| Kiro, Continue, Trae | `~/.kiro/skills`, `~/.continue/skills`, `~/.trae/skills` |

</details>

## Contributing

Issues and pull requests are welcome. The agent's instructions are in `skills/rundemo/SKILL.md`, and the plan format is in `skills/rundemo/references/steps.md`.

## License

[MIT](LICENSE)
