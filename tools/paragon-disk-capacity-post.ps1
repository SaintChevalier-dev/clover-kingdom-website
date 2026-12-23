<#
  Paragon disk readings -> cloverkingdom.net PARAGON bookshelf tags (draft 2026-12-22, NOT installed, NOT scheduled).
  Reads C:, D: and E: with Get-PSDrive and posts only { disk, totalBytes, usedBytes } plus a UTC readAt.
  No paths, file names, user names or machine names are sent.

  The shared key is read from the environment variable PARAGON_CAPACITY_KEY of the Windows user that runs the script.
  It is never written in this file.

  Usage:
    .\paragon-disk-capacity-post.ps1 -DryRun     # prints the JSON, posts nothing
    .\paragon-disk-capacity-post.ps1             # posts once to the auth Worker
  Run it by hand, or call it from something that already runs on Paragon. It sets up no timer of its own.
#>
param(
  [switch]$DryRun,
  [string]$Endpoint = "https://auth.cloverkingdom.net/internal/paragon-capacity"
)
$ErrorActionPreference = "Stop"

$volumes = @()
foreach ($letter in @("C", "D", "E")) {
  $d = Get-PSDrive -Name $letter -PSProvider FileSystem -ErrorAction SilentlyContinue
  if ($null -eq $d -or $null -eq $d.Used -or $null -eq $d.Free) { continue }
  $used = [int64]$d.Used
  $total = [int64]$d.Used + [int64]$d.Free
  if ($total -le 0) { continue }
  $volumes += [ordered]@{ disk = $letter; totalBytes = $total; usedBytes = $used }
}
if ($volumes.Count -eq 0) { Write-Error "No C, D or E drive reading."; exit 2 }

$body = [ordered]@{
  readAt  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
  volumes = $volumes
} | ConvertTo-Json -Depth 4 -Compress

if ($DryRun) { $body; exit 0 }

$key = [Environment]::GetEnvironmentVariable("PARAGON_CAPACITY_KEY", "User")
if (-not $key) { $key = $env:PARAGON_CAPACITY_KEY }
if (-not $key) { Write-Error "PARAGON_CAPACITY_KEY is not set for this user."; exit 3 }

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
try {
  $r = Invoke-RestMethod -Method Post -Uri $Endpoint -Headers @{ "X-Paragon-Key" = $key } -ContentType "application/json" -Body $body -TimeoutSec 20
  "posted: readAt=$($r.readAt) disks=$($r.disks -join ',')"
} catch {
  Write-Error ("post failed: " + $_.Exception.Message)
  exit 4
}
