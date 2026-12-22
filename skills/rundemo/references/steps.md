# Demo plan format

A plan is a list of segments, one per page load. A segment with a `url` opens that address first; a segment without one continues on whatever page the previous step led to (for example after an `agent` click).

```json
{
  "app": "Acme CRM",
  "subtitle": "Managing leads in two minutes",
  "options": { "pace": "auto", "rate": 1.0, "lang": "en-US", "voice": null, "accent": "#7c5cff" },
  "segments": [
    {
      "url": "https://app.example.com/leads",
      "steps": [
        { "card": "Acme CRM", "sub": "Managing leads in two minutes", "say": "Let me show you how your sales team tracks every lead in one place." },
        { "target": "text=Leads", "tip": "Every lead, one list", "say": "Everything starts on the Leads page." },
        { "target": "#search", "action": "type", "value": "Abebe", "when": "during", "say": "Finding someone is instant. Just start typing." },
        { "target": "[data-testid=stage]", "action": "select", "value": "Won", "say": "Filter by stage to see what's closing." },
        { "target": "text=Add lead", "action": "click", "waitFor": "[role=dialog]", "tip": "One click to capture a lead", "say": "Adding a new lead takes one click." },
        { "target": "text=Reports", "action": "agent", "do": { "click": "text=Reports" }, "say": "Now let's look at the numbers." }
      ]
    },
    {
      "steps": [
        { "target": "#revenue-chart", "tip": "Updates live", "say": "Revenue by month, updated as deals close." },
        { "card": "Acme CRM in short", "sub": "One place for every lead, from first contact to closed deal.", "points": ["Find any lead by typing a name", "Add a lead in one click", "See revenue update as deals close"], "say": "To sum up: every lead lives in one place, adding one takes a click, and your numbers stay current. Happy to take questions." }
      ]
    }
  ]
}
```

## Step fields

| Field | Meaning |
|---|---|
| `target` | Element to show. A CSS selector, or `text=Label` to match visible text, aria-label or placeholder (works in both DemoKit and Playwright). Optional for narration-only steps. |
| `say` | Narration. Spoken aloud and shown as a caption. |
| `tip` | Tooltip text next to the element. Keep it to 3–8 words. |
| `action` | `click` · `type` · `select` · `hover` · `scroll` · `wait` · `agent` · *(none)* |
| `value` | Text for `type`, option value for `select`, milliseconds for `wait`, pixels for `scroll` with no target. |
| `when` | When the action happens relative to the narration: `after` (default: say, then do), `before`, or `during` (at the same time; good for typing). |
| `clear` | `type` only: `false` appends to the existing text instead of replacing it. |
| `focus` | `false` keeps the page undimmed (cursor and tooltip only). |
| `waitFor` | Selector to wait for after the action, e.g. a dialog that opens. |
| `timeout` | Milliseconds to wait for `target` or `waitFor` (default 8000 / 10000). |
| `required` | `true` stops the demo if the target is missing. By default the step is narrated without a highlight and logged in `warnings`. |
| `pause` | Milliseconds of quiet after the step (default 500). |
| `card`, `sub`, `hold` | A full-screen title card instead of a page element (intro, chapter or outro). |
| `points` | With `card`: a list of short bullet points shown under `sub`. Use it for the closing summary. The card stays up 4 seconds after the narration unless `hold` says otherwise. |
| `do` | With `action: "agent"`: the real input to perform — `{"click": sel}`, `{"fill": [sel, text]}`, `{"press": "Enter"}`, `{"goto": url}`, `{"upload": [sel, file]}`. Defaults to a real click on `target`. |
| `handoff` | Optional plain-language note of the agent action, shown in `status().handoff`. |
| `label` | Short name shown in `status()`. |

## Options (second argument to `start`, or `DemoKit.config`)

`pace` (`auto` / `manual`) · `rate` (0.5–2) · `pitch` · `lang` (e.g. `en-US`, `en-GB`, `am-ET`) · `voice` (name or part of a name) · `muted` · `accent` (highlight color) · `dim` (0–1 darkness) · `cursor` (show the animated cursor) · `stepGap` · `typeDelay` (ms per character) · `tts` (runner mode: `{"provider": "azure" | "elevenlabs", "voice": …, "model": …}` narrates with a pre-generated cloud voice; see SKILL.md)

In a video (`--record`), `voice` and `lang` choose among the voices installed on the computer (on Linux, only `lang` counts), `rate` speeds up the speech as usual, `pitch` has no effect, and `pace` is always `auto`.

## Writing good narration

- One idea per step. Name the benefit before the button.
- About 150 spoken words per minute at rate 1, so a 5-minute demo is roughly 25–35 steps.
- Use plain punctuation. The voice pauses at full stops and commas.
- Avoid reading out URLs, IDs or long numbers.
