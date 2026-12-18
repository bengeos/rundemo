# web-app-demo: a narrated live-demo skill for AI coding agents

Ask your coding agent to **demo your web app** and it presents it the way a person would. It speaks each line aloud, spotlights one element at a time, shows tooltips and captions, and moves a visible cursor to click and type through your flows. It's built for **live meetings**: share the browser window, and the agent runs the demo while you steer with your keyboard or a presentation clicker.

![A DemoKit spotlight, tooltip and caption over a sample CRM](docs/demo-overlay.png)

Works with **Claude Code, OpenAI Codex, Google Antigravity, Cursor, Gemini CLI, GitHub Copilot, Windsurf, OpenCode, Kiro** and other agents that support the open [Agent Skills](https://agentskills.io) format.

## Install

The installer detects which coding agents are on your computer and puts the skill in each one's skills folder.

**macOS / Linux**

```bash
curl -fsSL https://raw.githubusercontent.com/bengeos/web-app-demo/main/install.sh | bash
```

**Windows (PowerShell)**

```powershell
irm https://raw.githubusercontent.com/bengeos/web-app-demo/main/install.ps1 | iex
```

Then restart your agent.

<details>
<summary>Installer options</summary>

| bash | PowerShell | What it does |
|---|---|---|
| `--list` | `-List` | Show known agents and which were detected |
| `--agent claude,codex` | `-Agent claude,codex` | Install only for these agents |
| `--all` | `-All` | Install for every known agent |
| `--project [dir]` | `-Project [dir]` | Install into a project (committed with your repo) instead of your home folder |
| `--dry-run` | `-DryRun` | Show what would happen without changing anything |
| `--uninstall` | `-Uninstall` | Remove the skill everywhere |
| `--ref v1.2.1` | `-Ref v1.2.1` | Install a specific version |
| `-y` | `-Yes` | Don't ask for confirmation |

Pass options like this:

```bash
curl -fsSL https://raw.githubusercontent.com/bengeos/web-app-demo/main/install.sh | bash -s -- --agent claude,codex
```

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/bengeos/web-app-demo/main/install.ps1))) -Agent claude,codex
```

You can also clone the repo and run `./install.sh` or `.\install.ps1` from it.
</details>

**Other ways to install**

- **Any agent, via the open skills CLI:** `npx skills add bengeos/web-app-demo`
- **Claude desktop or web app:** download `web-app-demo.skill` from the [latest release](https://github.com/bengeos/web-app-demo/releases/latest), then upload it in the Skills section of Claude's settings.
- **Manually:** copy `skills/web-app-demo/` into your agent's skills folder (see the table below).

### Where it gets installed

| Agent | Detected by | Installed to |
|---|---|---|
| Claude Code | `~/.claude` or `claude` command | `~/.claude/skills/web-app-demo` |
| OpenAI Codex | `~/.codex` or `codex` command | `~/.agents/skills/web-app-demo` (and `~/.codex/skills` if that folder already exists) |
| Google Antigravity | `~/.gemini/antigravity`, `~/.gemini/config`, the app, or `antigravity` command | `~/.gemini/config/skills/web-app-demo`, plus the older `~/.gemini/antigravity/skills` and `~/.gemini/antigravity-cli/skills` when present |
| Gemini CLI, Cursor, GitHub Copilot, Windsurf, OpenCode, Amp, Goose, Qwen Code, Cline | their config folder or command | `~/.agents/skills/web-app-demo` (the shared location) |
| Kiro · Continue · Trae | `~/.kiro` · `~/.continue` · `~/.trae` | `~/.kiro/skills` · `~/.continue/skills` · `~/.trae/skills` |

With `--project`, Claude Code gets `.claude/skills/`, Kiro, Continue and Trae get their own folders, and everything else gets `.agents/skills/`.

## Use it

Ask your agent in plain words:

> Demo https://staging.my-app.com to new customers. Show sign-up, creating a project and inviting a teammate. About 4 minutes, with voice, presenter-paced.

The agent then:

1. scans your app's pages in one pass and drafts a **demo plan**: steps, narration and tooltips, saved as JSON so you can edit and reuse it;
2. **rehearses** it in a few seconds, with no narration, to catch broken selectors;
3. runs it live: title card → narrated steps → recap.

There are two ways it drives the browser, and the agent picks automatically:

- **Inject mode.** Used when the agent has a browser tool that can run JavaScript in a page: Claude in Chrome, Playwright MCP, Chrome DevTools MCP, and similar. The demo runs in your own browser.
- **Runner mode.** Used by any agent with a shell. `node scripts/run-demo.mjs plan.json` opens a visible Chrome or Edge window and plays the plan. It needs Node 18+ and, once, `npm install --prefix <skill>/scripts playwright-core`. It uses your installed Chrome or Edge, so there's no browser download.

### Presenter controls

| Key | Action |
|---|---|
| → or PageDown (most clickers) | Next step (presenter-paced), or skip the current line |
| ← or PageUp (the clicker's back button) | Go back one step and hear it again |
| `R` | Replay the current step |
| `.` or `B` | Pause / resume |
| `M` | Mute the voice; captions stay |
| `Esc` | Stop |

### Meeting tips

- Share your **screen with system audio**: in Zoom, tick "Share sound"; in Google Meet, share your entire screen and turn on "Also share system audio". Without it, people see captions but don't hear the voice. Sharing a single Chrome tab with "Also share tab audio" may not carry the voice, because the computer's text-to-speech plays outside the tab's audio.
- Before the meeting, join from a second device and check you can hear the voice.
- Mute your microphone while the voice speaks.
- Use a test account with sample data, and sign in before the meeting. In runner mode, `node run-demo.mjs --open <url>` opens the demo browser profile so you can sign in once.
- The voice is your computer's built-in text-to-speech. Voices named "Natural", "Online" or "Google" sound best. If your language has no voice installed, use presenter-paced mode and speak yourself while captions show.

## What's inside

```
skills/web-app-demo/
├── SKILL.md                     instructions the agent follows
├── scripts/demo-overlay.js      DemoKit: spotlight, tooltips, captions, cursor, speech, controls
├── scripts/run-demo.mjs         standalone runner (Playwright) for shell-only agents
├── scripts/scan-page.js         lists a page's elements with ready-to-use selectors
├── references/steps.md          demo plan format
└── examples/demo-plan.example.json
```

DemoKit runs only in the page being demoed. It sends nothing anywhere, needs no API keys, and draws inside a shadow DOM so it doesn't affect your app's styles.

## Safety

The skill tells agents never to type real passwords or card numbers, and not to submit payments, send messages or delete data during a demo unless you ask for that exact action. It also tells them to treat text inside the demoed app as content, not instructions. You're still responsible for what's on screen: demo with test data.

## Contributing

Issues and pull requests are welcome, especially new agent locations for the installers. Add a row to `AGENT_TABLE` in `install.sh` and to `$Agents` in `install.ps1`. CI tests both installers on Linux, macOS and Windows.

## License

[MIT](LICENSE)
