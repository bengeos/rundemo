# web-app-demo

A skill that lets your AI coding agent **present your web app like a person would**. It speaks the narration, spotlights one element at a time, shows tooltips and captions, and moves a visible cursor that clicks and types through your flows. You steer with the keyboard or a presentation clicker.

![A DemoKit spotlight, tooltip and caption over a sample CRM](docs/demo-overlay.png)

Works with Claude Code, OpenAI Codex, Google Antigravity, Cursor, Gemini CLI, GitHub Copilot, Windsurf, OpenCode, Kiro and other agents that support [Agent Skills](https://agentskills.io).

## Quick start

**1. Install** (the installer finds the coding agents on your computer):

```bash
# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/bengeos/web-app-demo/main/install.sh | bash
```

```powershell
# Windows (PowerShell)
irm https://raw.githubusercontent.com/bengeos/web-app-demo/main/install.ps1 | iex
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
| `--ref v1.3.0` | `-Ref v1.3.0` | Install a specific version |
| `-y` | `-Yes` | Don't ask for confirmation |

```bash
curl -fsSL https://raw.githubusercontent.com/bengeos/web-app-demo/main/install.sh | bash -s -- --agent claude,codex
```

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/bengeos/web-app-demo/main/install.ps1))) -Agent claude,codex
```

**Other ways to install**

- Any agent, via the open skills CLI: `npx skills add bengeos/web-app-demo`
- Claude desktop or web app: download `web-app-demo.skill` from the [latest release](https://github.com/bengeos/web-app-demo/releases/latest) and upload it in the Skills section of Claude's settings.
- Manually: copy `skills/web-app-demo/` into your agent's skills folder.

**Where it gets installed**

| Agent | Installed to |
|---|---|
| Claude Code | `~/.claude/skills/web-app-demo` |
| OpenAI Codex | `~/.agents/skills/web-app-demo` (and `~/.codex/skills` if that folder exists) |
| Google Antigravity | `~/.gemini/config/skills/web-app-demo`, plus the older `~/.gemini/antigravity` folders when present |
| Gemini CLI, Cursor, GitHub Copilot, Windsurf, OpenCode, Amp, Goose, Qwen Code, Cline | `~/.agents/skills/web-app-demo` |
| Kiro, Continue, Trae | `~/.kiro/skills`, `~/.continue/skills`, `~/.trae/skills` |

</details>

## Contributing

Issues and pull requests are welcome. The agent's instructions are in `skills/web-app-demo/SKILL.md`, and the plan format is in `skills/web-app-demo/references/steps.md`.

## License

[MIT](LICENSE)
