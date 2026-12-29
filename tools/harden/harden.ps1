# HARDEN local runner for Paragon (2026-12-23). Tools live on D: only. Writes results to D:\Kingdom\tools\harden\results\<date>.
# Usage: powershell -File tools\harden\harden.ps1 -Repo D:\path\to\clover-kingdom-website
param([Parameter(Mandatory=$true)][string]$Repo)
$ErrorActionPreference = 'Continue'
$T = 'D:\Kingdom\tools\harden'
$Out = Join-Path $T ('results\' + (Get-Date -Format 'yyyy-MM-dd_HHmm'))
New-Item -ItemType Directory -Force $Out | Out-Null
$env:OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY = "$T\cache\osv"
$env:SEMGREP_SETTINGS_FILE = "$T\cache\semgrep\settings.yml"; $env:SEMGREP_LOG_FILE = "$Out\semgrep.log"
$env:SEMGREP_ENABLE_VERSION_CHECK = '0'; $env:SEMGREP_SEND_METRICS = 'off'; $env:PYTHONUTF8 = '1'
$fail = 0
node (Join-Path $Repo 'tools\harden\matrix.mjs') $Repo *> "$Out\matrix.txt"; if ($LASTEXITCODE -ne 0) { $fail = 1 }; "matrix exit $LASTEXITCODE"
& "$T\gitleaks-8.30.1\gitleaks.exe" git $Repo --redact --no-banner --exit-code 1 --report-format json --report-path "$Out\gitleaks.json" 2>$null; if ($LASTEXITCODE -ne 0) { $fail = 1 }; "gitleaks exit $LASTEXITCODE"
& "$T\osv-scanner-2.8.1\osv-scanner.exe" scan source -r --offline-vulnerabilities --download-offline-databases --format json --output-file "$Out\osv.json" $Repo 2>"$Out\osv.err"; $rc = $LASTEXITCODE; if ($rc -ne 0 -and $rc -ne 128) { $fail = 1 }; "osv exit $rc (128 = no package sources)"
& "$T\semgrep-1.190.0-venv\Scripts\semgrep.exe" scan --metrics=off --disable-version-check --config p/javascript --config p/xss --error --exclude archive --json --output "$Out\semgrep.json" $Repo 2>"$Out\semgrep.err"; if ($LASTEXITCODE -ne 0) { $fail = 1 }; "semgrep exit $LASTEXITCODE"
"results: $Out"; if ($fail) { 'HARDEN: FAIL (fail closed)'; exit 1 } else { 'HARDEN: PASS'; exit 0 }
