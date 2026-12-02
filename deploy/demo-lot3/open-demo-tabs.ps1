# Ouvre Google Chrome avec les onglets prêts pour la démo « Demolulu · Lot 3 »
$urls = @(
    "http://localhost:15173", # Archinex
    "http://localhost:15174", # IP Flow Manager (UI)
    "http://localhost:18080"  # Nautobot 3.x (admin / adminpassword)
)

$chromeCandidates = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
)

$chrome = $chromeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($chrome) {
    Start-Process -FilePath $chrome -ArgumentList (@("--new-window") + $urls)
} else {
    foreach ($u in $urls) { Start-Process $u }
}
