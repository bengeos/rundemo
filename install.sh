#!/usr/bin/env bash
# rundemo skill installer (macOS / Linux).
# Detects installed coding agents and copies the skill into each agent's skills folder.
#
#   curl -fsSL https://raw.githubusercontent.com/bengeos/rundemo/main/install.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/bengeos/rundemo/main/install.sh | bash -s -- --agent claude,codex
#
# Options:
#   --agent a,b     install only for these agents (ids from --list)
#   --all           install for every known agent, detected or not
#   --project [dir] install into a project folder (default: current dir) instead of your home folder
#   --uninstall     remove the skill from every location this installer uses
#   --dry-run       show what would happen, change nothing
#   --list          list known agents and whether they were detected
#   --ref <ref>     branch or tag to download (default: main)
#   -y, --yes       don't ask for confirmation
set -euo pipefail

REPO="bengeos/rundemo"
SKILL="rundemo"
OLD_SKILL="web-app-demo" # its earlier name; installing or removing also clears that folder
REF="main"
AGENTS_ARG=""; ALL=0; PROJECT=""; UNINSTALL=0; DRY=0; LIST=0; YES=0

# id | name | detect: dirs (:-separated, ~ = home) | detect: commands (:-separated) | global targets (;-separated;
#   leading ? = only if its parent folder exists, leading ! = only if the folder itself already exists) | project target
AGENT_TABLE=(
  "claude|Claude Code|~/.claude|claude|~/.claude/skills|.claude/skills"
  "codex|OpenAI Codex|~/.codex|codex|~/.agents/skills;!~/.codex/skills|.agents/skills"
  "antigravity|Google Antigravity|~/.gemini/antigravity:~/.gemini/config:~/.gemini/antigravity-cli:/Applications/Antigravity.app|antigravity:agy|~/.gemini/config/skills;?~/.gemini/antigravity/skills;?~/.gemini/antigravity-cli/skills|.agents/skills"
  "gemini|Gemini CLI|~/.gemini|gemini|~/.agents/skills|.agents/skills"
  "cursor|Cursor|~/.cursor:/Applications/Cursor.app|cursor:cursor-agent|~/.agents/skills|.agents/skills"
  "copilot|GitHub Copilot|~/.copilot|copilot|~/.agents/skills|.agents/skills"
  "windsurf|Windsurf|~/.codeium/windsurf:/Applications/Windsurf.app|windsurf|~/.agents/skills|.agents/skills"
  "opencode|OpenCode|~/.config/opencode|opencode|~/.agents/skills|.agents/skills"
  "amp|Amp|~/.config/amp|amp|~/.agents/skills|.agents/skills"
  "goose|Goose|~/.config/goose|goose|~/.agents/skills|.agents/skills"
  "qwen|Qwen Code|~/.qwen|qwen|~/.agents/skills|.agents/skills"
  "cline|Cline|~/.cline|cline|~/.agents/skills|.agents/skills"
  "kiro|Kiro|~/.kiro|kiro-cli:kiro|~/.kiro/skills|.kiro/skills"
  "continue|Continue|~/.continue|cn|~/.continue/skills|.continue/skills"
  "trae|Trae|~/.trae|trae|~/.trae/skills|.trae/skills"
)

say()  { printf '%s\n' "$*"; }
info() { printf '  \033[36m•\033[0m %s\n' "$*"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }
expand() { case "$1" in "~"|"~/"*) printf '%s' "${HOME}${1#\~}";; *) printf '%s' "$1";; esac; }

while [ $# -gt 0 ]; do
  case "$1" in
    --agent|--agents) AGENTS_ARG="${2:-}"; shift 2;;
    --all) ALL=1; shift;;
    --project) if [ -n "${2:-}" ] && [ "${2#-}" = "$2" ]; then PROJECT="$2"; shift 2; else PROJECT="$PWD"; shift; fi;;
    --uninstall) UNINSTALL=1; shift;;
    --dry-run) DRY=1; shift;;
    --list) LIST=1; shift;;
    --ref) REF="${2:-main}"; shift 2;;
    -y|--yes) YES=1; shift;;
    -h|--help) sed -n '2,20p' "$0" 2>/dev/null | sed 's/^# \{0,1\}//' || true; exit 0;;
    *) die "unknown option: $1 (try --help)";;
  esac
done

field() { printf '%s' "$1" | cut -d'|' -f"$2"; }

detected() { # $1 = table row
  local d c IFS=':'
  for d in $(field "$1" 3); do [ -e "$(expand "$d")" ] && return 0; done
  for c in $(field "$1" 4); do command -v "$c" >/dev/null 2>&1 && return 0; done
  return 1
}

if [ "$LIST" = 1 ]; then
  say "Known agents:"
  for row in "${AGENT_TABLE[@]}"; do
    if detected "$row"; then s="detected"; else s="-"; fi
    printf '  %-12s %-20s %-9s %s\n' "$(field "$row" 1)" "$(field "$row" 2)" "$s" "$(field "$row" 5 | tr ';' ' ' | tr -d '?!')"
  done
  exit 0
fi

# ---- pick agents ----
SELECTED=()
for row in "${AGENT_TABLE[@]}"; do
  id="$(field "$row" 1)"
  if [ -n "$AGENTS_ARG" ]; then
    case ",$AGENTS_ARG," in *",$id,"*) SELECTED+=("$row");; esac
  elif [ "$ALL" = 1 ] || [ "$UNINSTALL" = 1 ] || detected "$row"; then
    SELECTED+=("$row")
  fi
done
if [ -n "$AGENTS_ARG" ]; then
  IFS=',' read -r -a wanted <<< "$AGENTS_ARG"
  for w in "${wanted[@]}"; do
    found=0; for row in "${AGENT_TABLE[@]}"; do [ "$(field "$row" 1)" = "$w" ] && found=1; done
    [ "$found" = 1 ] || die "unknown agent '$w' (see --list)"
  done
fi
if [ ${#SELECTED[@]} -eq 0 ]; then
  warn "No supported coding agents were detected."
  say  "  Pick some with --agent (see --list), or use --all."
  exit 1
fi

# ---- work out target folders (deduplicated) ----
TARGETS=(); NAMES=()
add_target() { # $1 dir, $2 agent name
  local i
  for i in "${!TARGETS[@]}"; do
    if [ "${TARGETS[$i]}" = "$1" ]; then NAMES[$i]="${NAMES[$i]}, $2"; return; fi
  done
  TARGETS+=("$1"); NAMES+=("$2")
}
for row in "${SELECTED[@]}"; do
  name="$(field "$row" 2)"
  if [ -n "$PROJECT" ]; then
    add_target "$PROJECT/$(field "$row" 6)" "$name"
  else
    IFS=';' read -r -a tg <<< "$(field "$row" 5)"
    for t in "${tg[@]}"; do
      if [ "${t#!}" != "$t" ]; then
        t="$(expand "${t#!}")"
        if [ "$UNINSTALL" = 1 ] || [ -d "$t" ]; then add_target "$t" "$name"; fi
      elif [ "${t#\?}" != "$t" ]; then
        t="$(expand "${t#\?}")"
        if [ "$UNINSTALL" = 1 ] || [ -d "$(dirname "$t")" ]; then add_target "$t" "$name"; fi
      else
        add_target "$(expand "$t")" "$name"
      fi
    done
  fi
done

is_ours() { [ -f "$1/SKILL.md" ] && grep -Eq "^name: ($SKILL|$OLD_SKILL)\$" "$1/SKILL.md"; }

# ---- uninstall ----
if [ "$UNINSTALL" = 1 ]; then
  say "Removing $SKILL:"
  n=0
  for i in "${!TARGETS[@]}"; do
    for dest in "${TARGETS[$i]}/$SKILL" "${TARGETS[$i]}/$OLD_SKILL"; do
      if is_ours "$dest"; then
        if [ "$DRY" = 1 ]; then info "would remove $dest"; else rm -rf "$dest"; ok "removed $dest"; fi
        n=$((n+1))
      fi
    done
  done
  [ "$n" -gt 0 ] || say "  Nothing to remove."
  exit 0
fi

# ---- get the skill files ----
SRC=""
SCRIPT_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; fi
if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/skills/$SKILL/SKILL.md" ]; then
  SRC="$SCRIPT_DIR/skills/$SKILL"
else
  command -v tar >/dev/null || die "tar is required"
  TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
  URL="https://codeload.github.com/$REPO/tar.gz/$REF"
  if command -v curl >/dev/null; then curl -fsSL "$URL" | tar -xz -C "$TMP" || die "download failed: $URL"
  elif command -v wget >/dev/null; then wget -qO- "$URL" | tar -xz -C "$TMP" || die "download failed: $URL"
  else die "curl or wget is required"; fi
  SRC="$(find "$TMP" -maxdepth 3 -type d -path "*/skills/$SKILL" | head -n1)"
  [ -n "$SRC" ] && [ -f "$SRC/SKILL.md" ] || die "skill not found in download"
fi
VERSION="$(cat "$SRC/../../VERSION" 2>/dev/null || echo "$REF")"

# ---- confirm ----
say "Installing $SKILL ($VERSION) for:"
for i in "${!TARGETS[@]}"; do info "${NAMES[$i]}  →  ${TARGETS[$i]}/$SKILL"; done
if [ "$DRY" = 1 ]; then say "Dry run: nothing changed."; exit 0; fi
if [ "$YES" != 1 ] && [ -r /dev/tty ] && [ -t 1 ]; then
  printf 'Continue? [Y/n] '; read -r ans < /dev/tty || ans=""
  case "$ans" in n|N|no|NO) say "Cancelled."; exit 1;; esac
fi

# ---- install ----
for i in "${!TARGETS[@]}"; do
  dest="${TARGETS[$i]}/$SKILL"
  if [ -e "$dest" ] && ! is_ours "$dest"; then warn "skipped $dest (a different skill already uses that folder)"; continue; fi
  mkdir -p "${TARGETS[$i]}"
  rm -rf "$dest.tmp-install"; cp -R "$SRC" "$dest.tmp-install"
  rm -rf "$dest.tmp-install/scripts/node_modules"
  # Keep the Playwright that was installed into the version being replaced.
  if [ -d "$dest/scripts/node_modules" ]; then mv "$dest/scripts/node_modules" "$dest.tmp-install/scripts/node_modules"; fi
  rm -rf "$dest"; mv "$dest.tmp-install" "$dest"
  if is_ours "${TARGETS[$i]}/$OLD_SKILL"; then rm -rf "${TARGETS[$i]}/$OLD_SKILL"; fi
  ok "${NAMES[$i]}: $dest"
done

say ""
say "Done. Restart your agent(s) so they load the skill, then ask e.g.:"
say "  \"Demo https://my-app.example.com to new users, 3 minutes, with voice.\""
say "Using the Claude desktop or web app? Download rundemo.skill from"
say "  https://github.com/$REPO/releases/latest and upload it in Claude's Skills settings."
