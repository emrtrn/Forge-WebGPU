param(
  [string]$Path = "/?editor",
  # Project the editor opens; empty = samples/starter (npm run dev's default).
  [string]$Project = "",
  # When given, a missing $Project is initialized from this folder. Reopening
  # preserves edits in the copy; saving never touches the source.
  [string]$MirrorFrom = ""
)

# Starts `npm run dev` (port 5183, strictPort) hidden for the wanted project,
# then opens the page in the default browser. One editor at a time: a server
# on 5183 serving another project, or started before the newest schema file
# changed, is stopped first. Stop it with stop-dev-server.ps1.
$ErrorActionPreference = "Stop"

$Root = Resolve-Path (Join-Path $PSScriptRoot "..")
$Port = 5183
# Vite binds to "localhost" (may be ::1 only), so 127.0.0.1 can be refused.
$Base = "http://localhost:${Port}"
$Url = "${Base}${Path}"

function Normalize-Root {
  param([string]$Folder)
  return [System.IO.Path]::GetFullPath($Folder).TrimEnd('\', '/')
}

$WantedRoot = if ($Project -eq "") {
  Normalize-Root (Join-Path $Root "samples/starter")
} else {
  Normalize-Root $Project
}

function Get-ServedRoot {
  try {
    $Response = Invoke-WebRequest -Uri "${Base}/__forge/identity" -Headers @{ "X-Forge-Request" = "1" } -UseBasicParsing -TimeoutSec 1
    if ($Response.StatusCode -ne 200) { return $null }
    $Identity = $Response.Content | ConvertFrom-Json
    return Normalize-Root $Identity.project.root
  } catch {
    return $null
  }
}

function Test-Listening {
  return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

# The server's Node side imports `features/*/schema.ts` (and src/core) once at
# startup and Vite's own HMR never refreshes that copy, so a server older than
# the newest schema file normalizes saves with the old schema (it drops or
# rejects fields the editor already has). Returns the newest such file's
# write time when it is newer than the listening process, else $null.
function Get-StaleSchemaTime {
  $ProcessId = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -First 1
  if ($null -eq $ProcessId) { return $null }
  try {
    $Started = (Get-Process -Id $ProcessId -ErrorAction Stop).StartTime
  } catch {
    return $null
  }
  $Files = @()
  $Files += Get-ChildItem -Path (Join-Path $Root "src/features") -Filter "schema.ts" -Recurse -File -ErrorAction SilentlyContinue
  $Files += Get-ChildItem -Path (Join-Path $Root "src/core") -Filter "*.ts" -Recurse -File -ErrorAction SilentlyContinue
  $Files += Get-Item -LiteralPath (Join-Path $Root "tools/assets/engineRegistry.ts") -ErrorAction SilentlyContinue
  $Newest = $Files | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($null -ne $Newest -and $Newest.LastWriteTime -gt $Started) { return $Newest }
  return $null
}

$Served = Get-ServedRoot
$Stale = $null
if ($null -ne $Served -and $Served -ieq $WantedRoot) {
  $Stale = Get-StaleSchemaTime
  if ($null -eq $Stale) {
    Start-Process $Url
    Write-Host "Opened $Url ($WantedRoot)"
    exit 0
  }
  Write-Host "The running server is older than $($Stale.FullName) ($($Stale.LastWriteTime)); restarting it so it loads the current schemas."
}

if (Test-Listening) {
  if ($null -eq $Stale) {
    Write-Host "Port $Port serves $(if ($Served) { $Served } else { 'another server' }); stopping it."
  }
  & (Join-Path $PSScriptRoot "stop-dev-server.ps1")
  for ($Attempt = 0; $Attempt -lt 40 -and (Test-Listening); $Attempt += 1) {
    Start-Sleep -Milliseconds 250
  }
  if (Test-Listening) {
    Write-Host "Port $Port is still taken."
    exit 1
  }
}

if ($MirrorFrom -ne "" -and -not (Test-Path -LiteralPath (Join-Path $WantedRoot "forge.project.json"))) {
  $Source = Normalize-Root $MirrorFrom
  if (-not (Test-Path (Join-Path $Source "forge.project.json"))) {
    Write-Host "Not a Forge project: $Source"
    exit 1
  }
  if ($WantedRoot -ieq $Source -or $Source.StartsWith($WantedRoot + '\', [System.StringComparison]::OrdinalIgnoreCase) -or $WantedRoot.StartsWith($Source + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "The editor copy and source must be separate folders."
  }
  Write-Host "Initializing editor copy $Source -> $WantedRoot"
  # Add files to the new copy, never delete or resync an existing editor project.
  robocopy $Source $WantedRoot /E /XD (Join-Path $Source ".forge") (Join-Path $Source ".forge-cache") (Join-Path $Source ".forge-session") /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) {
    Write-Host "robocopy failed (exit $LASTEXITCODE)."
    exit 1
  }
}

$LogDir = Join-Path $Root ".dev-server"
New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
$OutLog = Join-Path $LogDir "dev-server.out.log"
$ErrLog = Join-Path $LogDir "dev-server.err.log"

if ($Project -eq "") {
  Remove-Item Env:FORGE_PROJECT_ROOT -ErrorAction SilentlyContinue
} else {
  $env:FORGE_PROJECT_ROOT = $WantedRoot
}

Start-Process `
  -FilePath "npm.cmd" `
  -ArgumentList @("run", "dev") `
  -WorkingDirectory $Root `
  -WindowStyle Hidden `
  -RedirectStandardOutput $OutLog `
  -RedirectStandardError $ErrLog | Out-Null

$Ready = $false
for ($Attempt = 0; $Attempt -lt 120; $Attempt += 1) {
  Start-Sleep -Milliseconds 250
  if ((Get-ServedRoot) -ieq $WantedRoot) {
    $Ready = $true
    break
  }
}

if (-not $Ready) {
  Write-Host "Dev server could not start on localhost:${Port} for $WantedRoot."
  Write-Host "Logs:"
  Write-Host "  $OutLog"
  Write-Host "  $ErrLog"
  exit 1
}

Start-Process $Url
Write-Host "Opened $Url ($WantedRoot)"
