# Builds the finished app into ..\fertig. Boards (..\Boards) are never touched.
# With -Zip it creates the package for sharing instead: ..\dist\Whiteboard-<version>-Windows.zip
# -Language de builds the app in German.
# Uses Electron and resedit from ..\node_modules (npm install), otherwise from the neighboring project Construction-Kit.
param([switch]$Zip, [ValidateSet('en', 'de')][string]$Language = 'en')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$mod = Join-Path $root 'node_modules'
if (-not (Test-Path "$mod\electron")) { $mod = Join-Path (Split-Path $root) 'Construction-Kit\node_modules' }
if (-not (Test-Path "$mod\electron\dist\electron.exe")) { throw 'Electron is missing. Please run "npm install" first.' }
# In the package, the app is in a subfolder because it keeps the boards next to its folder.
$target = if ($Zip) { Join-Path $root 'dist\Whiteboard\App' } else { Join-Path $root 'fertig' }
if (Get-Process Whiteboard -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$target\*" }) { throw 'Please close Whiteboard first.' }
if (Test-Path $target) { Remove-Item -Recurse -Force $target }
if ($Zip) { New-Item -ItemType Directory -Force (Split-Path $target) | Out-Null }
Copy-Item -Recurse "$mod\electron\dist" $target
Get-ChildItem "$target\locales" | Where-Object { $_.Name -notin 'de.pak', 'en-US.pak' } | Remove-Item
Remove-Item "$target\resources\default_app.asar" -ErrorAction SilentlyContinue
Copy-Item -Recurse "$root\app" "$target\resources\app"
$json = Get-Content -Raw "$root\app\package.json"
$version = ($json | ConvertFrom-Json).version
if ($Language -ne 'en') { [IO.File]::WriteAllText("$target\resources\app\package.json", $json.Replace('"language": "en"', "`"language`": `"$Language`"")) }
Rename-Item "$target\electron.exe" 'Whiteboard.exe'
$env:ELECTRON_RUN_AS_NODE = '1'
& "$mod\electron\dist\electron.exe" "$PSScriptRoot\exe.mjs" "$mod\resedit" "$target\Whiteboard.exe" "$root\app\icon.ico" $version | Out-Null
$code = $LASTEXITCODE; Remove-Item Env:ELECTRON_RUN_AS_NODE
if ($code) { throw 'The icon and name could not be set.' }
if ($Zip) {
  $package = Join-Path $root "dist\Whiteboard-$version-Windows.zip"
  if (Test-Path $package) { Remove-Item $package }
  # Only the folder App goes in, never boards from a trial run.
  & "$env:SystemRoot\System32\tar.exe" -a -cf $package -C "$root\dist" 'Whiteboard/App'
  if ($LASTEXITCODE) { throw 'The package could not be created.' }
  "Done: $package"
} else { "Done: $target\Whiteboard.exe ($version)" }
