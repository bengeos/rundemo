# rundemo skill installer (Windows PowerShell 5.1+ / PowerShell 7).
# Detects installed coding agents and copies the skill into each agent's skills folder.
#
#   irm https://raw.githubusercontent.com/bengeos/rundemo/main/install.ps1 | iex
#
# With options, download first:
#   & ([scriptblock]::Create((irm https://raw.githubusercontent.com/bengeos/rundemo/main/install.ps1))) -Agent claude,codex
#
#   -Agent a,b      install only for these agents (ids from -List)
#   -All            install for every known agent, detected or not
#   -Project [dir]  install into a project folder instead of your home folder
#   -Uninstall      remove the skill from every location this installer uses
#   -DryRun         show what would happen, change nothing
#   -List           list known agents and whether they were detected
#   -Ref <ref>      branch or tag to download (default: main)
#   -Yes            don't ask for confirmation
param(
  [string[]]$Agent = @(),
  [switch]$All,
  [string]$Project = $null,
  [switch]$Uninstall,
  [switch]$DryRun,
  [switch]$List,
  [string]$Ref = 'main',
  [switch]$Yes
)
$ErrorActionPreference = 'Stop'
$Repo = 'bengeos/rundemo'
$Skill = 'rundemo'
$OldSkill = 'web-app-demo' # its earlier name; installing or removing also clears that folder
$HomeDir = if ($env:USERPROFILE) { $env:USERPROFILE } elseif ($env:HOME) { $env:HOME } else { [Environment]::GetFolderPath('UserProfile') }
$Local = $env:LOCALAPPDATA

# Targets: plain = always; '?' prefix = only if its parent exists; '!' prefix = only if the folder itself exists
$Agents = @(
  @{ id='claude';      name='Claude Code';        dirs=@('~/.claude');                                   cmds=@('claude');                targets=@('~/.claude/skills');   project='.claude/skills' }
  @{ id='codex';       name='OpenAI Codex';       dirs=@('~/.codex');                                    cmds=@('codex');                 targets=@('~/.agents/skills','!~/.codex/skills'); project='.agents/skills' }
  @{ id='antigravity'; name='Google Antigravity'; dirs=@('~/.gemini/antigravity','~/.gemini/config','~/.gemini/antigravity-cli',"$Local/Programs/Antigravity"); cmds=@('antigravity','agy'); targets=@('~/.gemini/config/skills','?~/.gemini/antigravity/skills','?~/.gemini/antigravity-cli/skills'); project='.agents/skills' }
  @{ id='gemini';      name='Gemini CLI';         dirs=@('~/.gemini');                                   cmds=@('gemini');                targets=@('~/.agents/skills');   project='.agents/skills' }
  @{ id='cursor';      name='Cursor';             dirs=@('~/.cursor',"$Local/Programs/cursor");          cmds=@('cursor','cursor-agent'); targets=@('~/.agents/skills');   project='.agents/skills' }
  @{ id='copilot';     name='GitHub Copilot';     dirs=@('~/.copilot');                                  cmds=@('copilot');               targets=@('~/.agents/skills');   project='.agents/skills' }
  @{ id='windsurf';    name='Windsurf';           dirs=@('~/.codeium/windsurf',"$Local/Programs/Windsurf"); cmds=@('windsurf');           targets=@('~/.agents/skills');   project='.agents/skills' }
  @{ id='opencode';    name='OpenCode';           dirs=@('~/.config/opencode');                          cmds=@('opencode');              targets=@('~/.agents/skills');   project='.agents/skills' }
  @{ id='amp';         name='Amp';                dirs=@('~/.config/amp');                               cmds=@('amp');                   targets=@('~/.agents/skills');   project='.agents/skills' }
  @{ id='goose';       name='Goose';              dirs=@('~/.config/goose');                             cmds=@('goose');                 targets=@('~/.agents/skills');   project='.agents/skills' }
  @{ id='qwen';        name='Qwen Code';          dirs=@('~/.qwen');                                     cmds=@('qwen');                  targets=@('~/.agents/skills');   project='.agents/skills' }
  @{ id='cline';       name='Cline';              dirs=@('~/.cline');                                    cmds=@('cline');                 targets=@('~/.agents/skills');   project='.agents/skills' }
  @{ id='kiro';        name='Kiro';               dirs=@('~/.kiro');                                     cmds=@('kiro-cli','kiro');       targets=@('~/.kiro/skills');     project='.kiro/skills' }
  @{ id='continue';    name='Continue';           dirs=@('~/.continue');                                 cmds=@('cn');                    targets=@('~/.continue/skills'); project='.continue/skills' }
  @{ id='trae';        name='Trae';               dirs=@('~/.trae');                                     cmds=@('trae');                  targets=@('~/.trae/skills');     project='.trae/skills' }
)

function Expand-PathX([string]$p) {
  if ($p -eq '~' -or $p.StartsWith('~/')) { $p = $HomeDir + $p.Substring(1) }
  return [IO.Path]::GetFullPath(($p -replace '/', [IO.Path]::DirectorySeparatorChar))
}
function Test-Detected($a) {
  foreach ($d in $a.dirs) { if ($d -and (Test-Path -LiteralPath (Expand-PathX $d))) { return $true } }
  foreach ($c in $a.cmds) { if (Get-Command $c -ErrorAction SilentlyContinue) { return $true } }
  return $false
}
function Test-Ours([string]$dir) {
  $f = Join-Path $dir 'SKILL.md'
  return (Test-Path -LiteralPath $f) -and (Select-String -LiteralPath $f -Pattern "^name: ($Skill|$OldSkill)\s*$" -Quiet)
}

if ($List) {
  'Known agents:'
  foreach ($a in $Agents) {
    $s = if (Test-Detected $a) { 'detected' } else { '-' }
    '  {0,-12} {1,-20} {2,-9} {3}' -f $a.id, $a.name, $s, (($a.targets | ForEach-Object { $_.TrimStart('?','!') }) -join ' ')
  }
  return
}

# ---- pick agents ----
$wanted = @($Agent | ForEach-Object { $_ -split ',' } | Where-Object { $_ } | ForEach-Object { $_.Trim().ToLower() })
foreach ($w in $wanted) { if (-not ($Agents | Where-Object { $_.id -eq $w })) { throw "Unknown agent '$w' (see -List)" } }
$selected = @($Agents | Where-Object {
  if ($wanted.Count) { $wanted -contains $_.id } else { $All -or $Uninstall -or (Test-Detected $_) }
})
if (-not $selected.Count) {
  Write-Warning 'No supported coding agents were detected. Pick some with -Agent (see -List), or use -All.'
  return
}

# ---- target folders (deduplicated) ----
$targets = [ordered]@{}
function Add-Target([string]$dir, [string]$name) {
  if ($targets.Contains($dir)) { $targets[$dir] = "$($targets[$dir]), $name" } else { $targets[$dir] = $name }
}
$projectMode = $PSBoundParameters.ContainsKey('Project')
if ($projectMode -and -not $Project) { $Project = (Get-Location).Path }
foreach ($a in $selected) {
  if ($projectMode) { Add-Target ([IO.Path]::GetFullPath((Join-Path $Project $a.project))) $a.name; continue }
  foreach ($t in $a.targets) {
    if ($t.StartsWith('!')) { $p = Expand-PathX $t.Substring(1); if ($Uninstall -or (Test-Path -LiteralPath $p)) { Add-Target $p $a.name } }
    elseif ($t.StartsWith('?')) { $p = Expand-PathX $t.Substring(1); if ($Uninstall -or (Test-Path -LiteralPath (Split-Path $p -Parent))) { Add-Target $p $a.name } }
    else { Add-Target (Expand-PathX $t) $a.name }
  }
}

# ---- uninstall ----
if ($Uninstall) {
  "Removing ${Skill}:"
  $n = 0
  foreach ($dir in $targets.Keys) {
    foreach ($dest in (Join-Path $dir $Skill), (Join-Path $dir $OldSkill)) {
      if (Test-Ours $dest) {
        if ($DryRun) { "  - would remove $dest" } else { Remove-Item -LiteralPath $dest -Recurse -Force; "  + removed $dest" }
        $n++
      }
    }
  }
  if (-not $n) { '  Nothing to remove.' }
  return
}

# ---- get the skill files ----
$src = $null; $tmp = $null
$here = if ($PSScriptRoot) { $PSScriptRoot } else { $null }
if ($here -and (Test-Path (Join-Path $here "skills/$Skill/SKILL.md"))) {
  $src = Join-Path $here "skills/$Skill"
} else {
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("wad-" + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp | Out-Null
  $zip = Join-Path $tmp 'src.zip'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -UseBasicParsing -Uri "https://codeload.github.com/$Repo/zip/$Ref" -OutFile $zip
  Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force
  $found = Get-ChildItem -Path $tmp -Directory -Recurse -Filter $Skill | Where-Object { Test-Path (Join-Path $_.FullName 'SKILL.md') } | Select-Object -First 1
  if (-not $found) { throw 'Skill not found in download.' }
  $src = $found.FullName
}
$verFile = Join-Path (Split-Path (Split-Path $src -Parent) -Parent) 'VERSION'
$version = if (Test-Path $verFile) { (Get-Content $verFile -Raw).Trim() } else { $Ref }

try {
  "Installing $Skill ($version) for:"
  foreach ($dir in $targets.Keys) { "  * $($targets[$dir])  ->  $(Join-Path $dir $Skill)" }
  if ($DryRun) { 'Dry run: nothing changed.'; return }
  if (-not $Yes -and [Environment]::UserInteractive -and -not [Console]::IsInputRedirected) {
    $ans = Read-Host 'Continue? [Y/n]'
    if ($ans -match '^(n|no)$') { 'Cancelled.'; return }
  }
  foreach ($dir in $targets.Keys) {
    $dest = Join-Path $dir $Skill
    if ((Test-Path -LiteralPath $dest) -and -not (Test-Ours $dest)) { Write-Warning "Skipped $dest (a different skill already uses that folder)"; continue }
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    # Keep the Playwright that was installed into the version being replaced.
    $nm = Join-Path $dest 'scripts/node_modules'
    $kept = "$dest.node_modules"
    if (Test-Path -LiteralPath $nm) { Move-Item -LiteralPath $nm -Destination $kept }
    if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Recurse -Force }
    Copy-Item -LiteralPath $src -Destination $dest -Recurse -Force
    if (Test-Path -LiteralPath $nm) { Remove-Item -LiteralPath $nm -Recurse -Force }
    if (Test-Path -LiteralPath $kept) { Move-Item -LiteralPath $kept -Destination $nm }
    $old = Join-Path $dir $OldSkill
    if (Test-Ours $old) { Remove-Item -LiteralPath $old -Recurse -Force }
    "  + $($targets[$dir]): $dest"
  }
  ''
  'Done. Restart your agent(s) so they load the skill, then ask e.g.:'
  '  "Demo https://my-app.example.com to new users, 3 minutes, with voice."'
  'Using the Claude desktop or web app? Download rundemo.skill from'
  "  https://github.com/$Repo/releases/latest and upload it in Claude's Skills settings."
} finally {
  if ($tmp -and (Test-Path $tmp)) { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}
