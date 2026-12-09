# =====================================================================
#  Genesis Nova PC Backup  ·  Genesis Nova CRM
#  Runs on an office PC every hour (set up by Install-GenesisBackup.bat).
#  It copies, into THIS folder:
#    Data backups\   the nightly full CRM backups (.json.gz = restore file, .xlsx = readable)
#    Files - CRM\    mail / ticket / lead attachments
#    Files - HR\     employee documents (Aadhaar, PAN, Form 16 ...)
#    Files - Brand\  logo / mail banner pictures
#  Only NEW or CHANGED files are downloaded. Nothing is ever deleted here, even if it
#  is deleted in the CRM. It only READS from the CRM — it never changes anything there.
#  Team Chat files are not copied (they stay private to the chat members).
#  Log: backup.log next to this file.   First run / check by hand:  -Test
#  Tip: put this folder inside Google Drive / OneDrive and the copy goes to the cloud too.
# =====================================================================
param([switch]$Test)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

$CRM  = "__CRM_URL__"
$ANON = "__CRM_ANON__"
$KEY  = "__BACKUP_KEY__"
$FN   = "$CRM/functions/v1/pc-backup"

$Here  = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogF  = Join-Path $Here "backup.log"
$State = Join-Path $Here "backup-state.json"
$Tmp   = Join-Path $Here ".partial"
$Folders = @{ "backups" = "Data backups"; "crm-files" = "Files - CRM"; "hr-docs" = "Files - HR"; "brand" = "Files - Brand" }

function Log([string]$m) {
  $line = "{0}  {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $m
  Add-Content -Path $LogF -Value $line -Encoding UTF8
  Write-Host $line
}
if ((Test-Path $LogF) -and ((Get-Item $LogF).Length -gt 1MB)) { Get-Content $LogF -Tail 2000 | Set-Content $LogF -Encoding UTF8 }

# one run at a time (the first copy can take longer than an hour)
$mutex = New-Object Threading.Mutex($false, "GenesisNovaPcBackup")
if (-not $mutex.WaitOne(0)) { Write-Host "Pichhla backup abhi chal raha hai - skip"; exit 0 }

function Call([hashtable]$body) {
  $body.key = $KEY
  $body.pc = $env:COMPUTERNAME
  $bytes = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 6 -Compress))
  $hdr = @{ apikey = $ANON; Authorization = "Bearer $ANON" }
  for ($a = 1; ; $a++) {
    try {
      return Invoke-RestMethod -Uri $FN -Method Post -Body $bytes -ContentType "application/json; charset=utf-8" -Headers $hdr -TimeoutSec 120
    } catch {
      $code = 0; try { $code = [int]$_.Exception.Response.StatusCode } catch { }
      $msg = $_.Exception.Message
      if ($_.ErrorDetails -and $_.ErrorDetails.Message) { try { $msg = ($_.ErrorDetails.Message | ConvertFrom-Json).error } catch { $msg = $_.ErrorDetails.Message } }
      if ($code -eq 401 -or $code -eq 400 -or $a -ge 3) { throw "CRM: $msg" }
      Start-Sleep -Seconds (5 * $a)        # internet hiccup: try again
    }
  }
}

# CRM path (bucket + "a/b/c.pdf") -> a safe path inside this folder
function LocalPath([string]$bucket, [string]$name) {
  $top = $Folders[$bucket]; if (-not $top) { $top = $bucket }
  $parts = @()
  foreach ($p in ($name -split "/")) {
    $s = ($p -replace '[<>:"|?*\\\x00-\x1f]', "_").Trim().TrimEnd(".")
    if ($s -eq "" -or $s -eq "." -or $s -eq "..") { continue }
    $parts += $s
  }
  if ($parts.Count -eq 0) { return $null }
  return Join-Path (Join-Path $Here $top) ($parts -join "\")
}

function Save-State([string]$cursor) {
  @{ cursor = $cursor } | ConvertTo-Json | Set-Content -Path $State -Encoding UTF8
}

$got = 0; $gotBytes = 0; $err = $null
try {
  $cursor = ""
  if (Test-Path $State) { try { $cursor = [string](Get-Content $State -Raw | ConvertFrom-Json).cursor } catch { } }
  if ($Test) { Log "Test: CRM se jud rahe hain ..." }
  New-Item -ItemType Directory -Force -Path $Tmp | Out-Null

  while ($true) {
    $page = Call @{ action = "list"; cursor = $cursor }
    $items = @($page.items)
    if ($items.Count -eq 0) { break }

    # which ones are missing / changed on this PC
    $need = @()
    foreach ($it in $items) {
      $lp = LocalPath $it.bucket $it.name
      if (-not $lp) { continue }
      if ((Test-Path -LiteralPath $lp) -and ((Get-Item -LiteralPath $lp).Length -eq [int64]$it.size)) { continue }
      $need += $it
    }

    # download in groups of 50 (links last 1 hour)
    for ($i = 0; $i -lt $need.Count; $i += 50) {
      $grp = @($need[$i..([Math]::Min($i + 49, $need.Count - 1))])
      $signed = Call @{ action = "sign"; items = @($grp | ForEach-Object { @{ bucket = $_.bucket; name = $_.name } }) }
      foreach ($sx in @($signed.items)) {
        if (-not $sx.url) { Log ("! link nahi mila: {0}/{1}" -f $sx.bucket, $sx.name); continue }
        $lp = LocalPath $sx.bucket $sx.name
        $dir = Split-Path -Parent $lp
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
        $part = Join-Path $Tmp ([Guid]::NewGuid().ToString("N"))
        $url = $sx.url; if ($url -notmatch '^https?://') { $url = "$CRM/storage/v1$url" }
        Invoke-WebRequest -Uri $url -OutFile $part -UseBasicParsing -TimeoutSec 1800
        Move-Item -LiteralPath $part -Destination $lp -Force
        $got++; $gotBytes += (Get-Item -LiteralPath $lp).Length
        if ($Test -or $got % 25 -eq 0) { Log ("+ {0}\{1}" -f $Folders[$sx.bucket], ($sx.name -replace "/", "\")) }
      }
    }

    # this page is done -> move the bookmark past it
    $cursor = [string]$page.next
    Save-State $cursor
    if (-not $page.more) { break }
  }
} catch {
  $err = "$_"
  Log "ERROR: $err"
} finally {
  if (Test-Path $Tmp) { Remove-Item -LiteralPath $Tmp -Recurse -Force -ErrorAction SilentlyContinue }
}

# what is on this PC now (sent to the CRM's Backup card)
$files = 0; $bytes = 0
foreach ($f in $Folders.Values) {
  $p = Join-Path $Here $f
  if (Test-Path $p) { $m = Get-ChildItem -LiteralPath $p -Recurse -File | Measure-Object -Property Length -Sum; $files += $m.Count; if ($m.Sum) { $bytes += $m.Sum } }
}
try { Call @{ action = "done"; files = $files; bytes = $bytes; got = $got; error = $err } | Out-Null } catch { if (-not $err) { $err = "$_"; Log "ERROR: $err" } }

$mb = [Math]::Round($bytes / 1MB, 1)
if ($err) {
  Log ("Backup adhoora: is baar {0} file aayi, PC pe ab {1} file ({2} MB)" -f $got, $files, $mb)
  $mutex.ReleaseMutex(); exit 1
}
Log ("OK: is baar {0} nayi file, PC pe kul {1} file ({2} MB)" -f $got, $files, $mb)
$mutex.ReleaseMutex(); exit 0
