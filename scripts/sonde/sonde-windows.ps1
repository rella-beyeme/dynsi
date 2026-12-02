<#
=====================================================================
 DynMapSI : sonde de découverte pour Windows Server
---------------------------------------------------------------------
 Envoie à DynMapSI ce que voit le serveur : nom, IP, système, capacité
 (cœurs, mémoire, disque), logiciels installés, ports en écoute et
 connexions établies. Rien n'entre directement dans le référentiel :
 tout arrive dans « Découverte », à qualifier par la DSI.

 Lecture seule : la sonde ne modifie rien sur le serveur.

 Usage (PowerShell en administrateur) :
   .\sonde-windows.ps1 -Url https://dynmapsi.dyneff.fr -Token <PROBE_TOKEN>
 Certificat interne pas encore approuvé sur le serveur : ajouter -Insecure
 Tâche planifiée quotidienne : voir scripts/sonde/README.md
=====================================================================
#>
param(
  [Parameter(Mandatory = $true)][string]$Url,
  [Parameter(Mandatory = $true)][string]$Token,
  [switch]$Insecure,
  [switch]$DryRun
)
$ErrorActionPreference = "Stop"

$cs  = Get-CimInstance Win32_ComputerSystem
$os  = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_Processor
$virtual = ($cs.Model -match "Virtual|VMware|KVM|HVM|Xen") -or ($cs.Manufacturer -match "VMware|QEMU|Xen|Microsoft Corporation" -and $cs.Model -match "Virtual")
# Une VM compte ses processeurs logiques (vCPU), un serveur physique ses cœurs
$cores = if ($virtual) { ($cpu | Measure-Object NumberOfLogicalProcessors -Sum).Sum } else { ($cpu | Measure-Object NumberOfCores -Sum).Sum }
$ramGb = [math]::Round($cs.TotalPhysicalMemory / 1GB, 1)
$diskGb = [math]::Round(((Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3") | Measure-Object Size -Sum).Sum / 1GB, 0)
$fqdn = ([System.Net.Dns]::GetHostEntry($env:COMPUTERNAME)).HostName.ToLower()
$ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } | Select-Object -First 1).IPAddress

# Logiciels installés (registre 64 et 32 bits), sans les mises à jour
$keys = "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*", "HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*"
$software = Get-ItemProperty $keys -ErrorAction SilentlyContinue |
  Where-Object { $_.DisplayName -and -not $_.SystemComponent -and $_.DisplayName -notmatch "^(Update for|Security Update|Hotfix|KB\d+)" } |
  Sort-Object DisplayName -Unique |
  ForEach-Object { @{ name = $_.DisplayName; version = $_.DisplayVersion; publisher = $_.Publisher } }

$proc = @{}
Get-Process | ForEach-Object { $proc[$_.Id] = $_.ProcessName }
$listening = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object { $_.LocalAddress -notin @("127.0.0.1", "::1") } |
  Sort-Object LocalPort -Unique |
  ForEach-Object { @{ port = [int]$_.LocalPort; process = $proc[[int]$_.OwningProcess] } }
# Connexions sortantes établies : une ligne par destination et port (flux à qualifier)
$connections = Get-NetTCPConnection -State Established -ErrorAction SilentlyContinue |
  Where-Object { $_.RemoteAddress -notin @("127.0.0.1", "::1") -and $_.RemotePort -lt 49152 } |
  Sort-Object RemoteAddress, RemotePort -Unique |
  ForEach-Object { @{ remote = $_.RemoteAddress; port = [int]$_.RemotePort; process = $proc[[int]$_.OwningProcess] } }

$body = @{
  hostname    = $fqdn
  ip          = $ip
  os          = "$($os.Caption) $($os.Version)"
  virtual     = [bool]$virtual
  cpuCores    = [int]$cores
  ramGb       = $ramGb
  diskGb      = $diskGb
  software    = @($software)
  listening   = @($listening)
  connections = @($connections)
} | ConvertTo-Json -Depth 4 -Compress

if ($DryRun) { $body; exit 0 }

if ($Insecure) {
  if ($PSVersionTable.PSVersion.Major -ge 7) { $PSDefaultParameterValues["Invoke-RestMethod:SkipCertificateCheck"] = $true }
  else { [System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true } }
}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$r = Invoke-RestMethod -Method Post -Uri "$($Url.TrimEnd('/'))/api/probe" -Headers @{ Authorization = "Bearer $Token" } -ContentType "application/json; charset=utf-8" -Body ([System.Text.Encoding]::UTF8.GetBytes($body))
Write-Host "DynMapSI : $($r.items) élément(s) envoyé(s), $($r.created) nouveau(x)."
