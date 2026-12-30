# Baut die fertige App nach ..\fertig. Boards (..\Boards) werden dabei nie angefasst.
# Mit -Zip entsteht stattdessen das Paket zum Weitergeben: ..\dist\Whiteboard-<Version>-Windows.zip
# Nutzt Electron und resedit aus ..\node_modules (npm install), sonst aus dem Nachbarprojekt Construction-Kit.
param([switch]$Zip)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$mod = Join-Path $root 'node_modules'
if (-not (Test-Path "$mod\electron")) { $mod = Join-Path (Split-Path $root) 'Construction-Kit\node_modules' }
if (-not (Test-Path "$mod\electron\dist\electron.exe")) { throw 'Electron fehlt. Bitte zuerst "npm install" ausfuehren.' }
# Im Paket liegt die App in einem Unterordner, weil sie die Boards neben ihrem Ordner ablegt.
$ziel = if ($Zip) { Join-Path $root 'dist\Whiteboard\App' } else { Join-Path $root 'fertig' }
if (Get-Process Whiteboard -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$ziel\*" }) { throw 'Bitte zuerst Whiteboard schliessen.' }
if (Test-Path $ziel) { Remove-Item -Recurse -Force $ziel }
if ($Zip) { New-Item -ItemType Directory -Force (Split-Path $ziel) | Out-Null }
Copy-Item -Recurse "$mod\electron\dist" $ziel
Get-ChildItem "$ziel\locales" | Where-Object { $_.Name -notin 'de.pak', 'en-US.pak' } | Remove-Item
Remove-Item "$ziel\resources\default_app.asar" -ErrorAction SilentlyContinue
Copy-Item -Recurse "$root\app" "$ziel\resources\app"
$version = (Get-Content -Raw "$root\app\package.json" | ConvertFrom-Json).version
Rename-Item "$ziel\electron.exe" 'Whiteboard.exe'
$env:ELECTRON_RUN_AS_NODE = '1'
& "$mod\electron\dist\electron.exe" "$PSScriptRoot\exe.mjs" "$mod\resedit" "$ziel\Whiteboard.exe" "$root\app\icon.ico" $version | Out-Null
$code = $LASTEXITCODE; Remove-Item Env:ELECTRON_RUN_AS_NODE
if ($code) { throw 'Symbol und Name konnten nicht gesetzt werden.' }
if ($Zip) {
  $paket = Join-Path $root "dist\Whiteboard-$version-Windows.zip"
  if (Test-Path $paket) { Remove-Item $paket }
  # Nur der Ordner App kommt hinein, nie Boards aus einem Probelauf.
  & "$env:SystemRoot\System32\tar.exe" -a -cf $paket -C "$root\dist" 'Whiteboard/App'
  if ($LASTEXITCODE) { throw 'Das Paket konnte nicht erstellt werden.' }
  "Fertig: $paket"
} else { "Fertig: $ziel\Whiteboard.exe ($version)" }
