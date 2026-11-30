# =====================================================================
#  Genesis Tally Connector  ·  Genesis Nova CRM
#  Runs on the office PC that has TallyPrime (every 15 minutes, set up by Install-GenesisTally.bat).
#  It asks TallyPrime on THIS PC (http://localhost:9000) four questions and sends the answers to the CRM:
#    companies · customers (Sundry Debtors) · sales bills of the last ~13 months · pending bills
#  It only READS from Tally — it never changes anything in Tally.
#  Log: connector.log next to this file.   Test run (also saves Tally's answers in .\debug):  -Test
#  Needs: TallyPrime open with the company loaded, and F1 > Settings > Connectivity >
#         "TallyPrime acts as: Both", Port 9000.
# =====================================================================
param([switch]$Test)
$ErrorActionPreference = "Stop"
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

$CRM   = "__CRM_URL__"
$ANON  = "__CRM_ANON__"
$KEY   = "__CONNECTOR_KEY__"
$TALLY = "http://localhost:9000"
$DAYS  = 400

$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogF = Join-Path $Here "connector.log"
$Dbg  = Join-Path $Here "debug"

function Log([string]$m) {
  $line = "{0}  {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $m
  Add-Content -Path $LogF -Value $line -Encoding UTF8
  Write-Host $line
}
# keep the log short
if ((Test-Path $LogF) -and ((Get-Item $LogF).Length -gt 1MB)) { Get-Content $LogF -Tail 2000 | Set-Content $LogF -Encoding UTF8 }

function Esc([string]$s) { return [Security.SecurityElement]::Escape($s) }

function Ask-Tally([string]$name, [string]$xml) {
  $bytes = [Text.Encoding]::UTF8.GetBytes($xml)
  $r = Invoke-WebRequest -Uri $TALLY -Method Post -Body $bytes -ContentType "text/xml; charset=utf-8" -UseBasicParsing -TimeoutSec 300
  $ms = New-Object IO.MemoryStream
  $r.RawContentStream.Position = 0
  $r.RawContentStream.CopyTo($ms)
  $raw = $ms.ToArray()
  # Tally answers in UTF-8 or UTF-16 — read either
  if ($raw.Length -ge 2 -and (($raw[0] -eq 0xFF -and $raw[1] -eq 0xFE) -or ($raw.Length -gt 3 -and $raw[1] -eq 0 -and $raw[3] -eq 0))) {
    $text = [Text.Encoding]::Unicode.GetString($raw)
  } else {
    $text = [Text.Encoding]::UTF8.GetString($raw)
  }
  $text = $text.TrimStart([char]0xFEFF)
  if ($Test) {
    if (-not (Test-Path $Dbg)) { New-Item -ItemType Directory -Path $Dbg | Out-Null }
    Set-Content -Path (Join-Path $Dbg ($name + ".xml")) -Value $text -Encoding UTF8
  }
  return $text
}

function Send-Crm([string]$company, [string]$kind, [string]$xml) {
  $body = @{ p_key = $KEY; p_company = $company; p_kind = $kind; p_xml = $xml; p_agent = ("ps-1 " + $env:COMPUTERNAME) } | ConvertTo-Json -Compress
  $h = @{ apikey = $ANON; Authorization = ("Bearer " + $ANON) }
  return Invoke-RestMethod -Uri ($CRM + "/rest/v1/rpc/tally_push") -Method Post -Headers $h -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 300
}

function Req([string]$id, [string]$company, [string]$tdl, [string]$extra) {
  $cv = ""
  if ($company) { $cv = "<SVCURRENTCOMPANY>" + (Esc $company) + "</SVCURRENTCOMPANY>" }
  return '<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>' + $id +
         '</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>' + $cv + $extra +
         '</STATICVARIABLES><TDL><TDLMESSAGE>' + $tdl + '</TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>'
}

$Q_COMPANIES = '<COLLECTION NAME="GNCompanies" ISMODIFY="No"><TYPE>Company</TYPE><FETCH>Name</FETCH></COLLECTION>'
$Q_LEDGERS   = '<COLLECTION NAME="GNDebtors" ISMODIFY="No"><TYPE>Ledger</TYPE><CHILDOF>$$GroupSundryDebtors</CHILDOF><BELONGSTO>Yes</BELONGSTO>' +
               '<FETCH>Name,Parent,PartyGSTIN,LedGSTRegDetails.GSTIN,LedgerMobile,LedgerPhone,Email,ClosingBalance</FETCH></COLLECTION>'
$Q_SALES     = '<COLLECTION NAME="GNSales" ISMODIFY="No"><TYPE>Voucher</TYPE>' +
               '<FETCH>Date,GUID,VoucherNumber,VoucherTypeName,PartyLedgerName,Amount,IsCancelled,IsOptional,LedgerEntries.LedgerName,LedgerEntries.Amount,AllLedgerEntries.LedgerName,AllLedgerEntries.Amount</FETCH>' +
               '<FILTER>GNIsSales</FILTER></COLLECTION><SYSTEM TYPE="Formulae" NAME="GNIsSales">$$IsSales:$VoucherTypeName</SYSTEM>'
$Q_BILLS     = '<COLLECTION NAME="GNBills" ISMODIFY="No"><TYPE>Bills</TYPE><FETCH>Name,Parent,ClosingBalance,BillDate,BillCreditPeriod</FETCH></COLLECTION>'

try {
  Log "---- start"
  if ($KEY -like "__*") { throw "Ye connector file adhoori hai — CRM se dobara download karo (Automation > Tally)." }
  # sales bills month by month: every run the last 2 months, once a day (and on the first run / -Test) the whole ~13 months
  $StateF = Join-Path $Here "last-full-sync.txt"
  $today = (Get-Date).ToString("yyyy-MM-dd")
  $full = $Test -or -not (Test-Path $StateF) -or ((Get-Content $StateF -ErrorAction SilentlyContinue) -ne $today)
  $months = 2; if ($full) { $months = [math]::Ceiling($DAYS / 30) + 1 }
  $first = (Get-Date -Day 1).Date

  try { $cx = Ask-Tally "companies" (Req "GNCompanies" "" $Q_COMPANIES "") }
  catch { throw ("Tally se baat nahi ho payi (" + $_.Exception.Message + ") — Tally khula hai? F1 > Settings > Connectivity > Both, Port 9000?") }
  $r = Send-Crm "" "companies" $cx
  $companies = @($r.companies)
  if ($companies.Count -eq 0) { throw "Tally mein koi company khuli nahi — Tally mein company load karo" }
  Log ("companies: " + ($companies -join ", "))

  foreach ($co in $companies) {
    $r = Send-Crm $co "ledgers" (Ask-Tally ("ledgers-" + $companies.IndexOf($co)) (Req "GNDebtors" $co $Q_LEDGERS ""))
    Log ("[" + $co + "] customers: " + ($r | ConvertTo-Json -Compress))
    $nNew = 0; $nUpd = 0; $nV = 0
    for ($m = $months - 1; $m -ge 0; $m--) {
      $from = $first.AddMonths(-$m); $to = $from.AddMonths(1).AddDays(-1)
      $period = '<SVFROMDATE TYPE="Date">' + $from.ToString("yyyyMMdd") + '</SVFROMDATE><SVTODATE TYPE="Date">' + $to.ToString("yyyyMMdd") + '</SVTODATE>'
      $r = Send-Crm $co "sales" (Ask-Tally ("sales-" + $companies.IndexOf($co) + "-" + $from.ToString("yyyy-MM")) (Req "GNSales" $co $Q_SALES $period))
      if ($r.ok -eq $false) { Log ("[" + $co + "] " + $from.ToString("MMM yyyy") + ": " + ($r | ConvertTo-Json -Compress)) }
      $nNew += [int]$r.new; $nUpd += [int]$r.updated; $nV += [int]$r.vouchers
    }
    Log ("[" + $co + "] bills (" + $months + " months): " + $nV + " seen, " + $nNew + " new, " + $nUpd + " updated")
    $r = Send-Crm $co "bills" (Ask-Tally ("pending-" + $companies.IndexOf($co)) (Req "GNBills" $co $Q_BILLS ""))
    Log ("[" + $co + "] payments: " + ($r | ConvertTo-Json -Compress))
  }
  if ($full) { Set-Content -Path $StateF -Value $today }
  Log "---- done"
  if ($Test) { Log ("Test ho gaya. Tally ke jawab yahan save hain: " + $Dbg) }
} catch {
  $msg = $_.Exception.Message
  if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $msg += " | " + $_.ErrorDetails.Message }
  Log ("ERROR: " + $msg)
  if ($Test) { Read-Host "Enter dabao" | Out-Null }
  exit 1
}
