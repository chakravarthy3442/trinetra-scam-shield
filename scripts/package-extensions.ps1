$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$releaseDir = Join-Path $root "release"
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null

$extWebZip = Join-Path $releaseDir "trinetra-tab-bot.zip"
$extAmbientZip = Join-Path $releaseDir "trinetra-ambient.zip"

if (Test-Path $extWebZip) { Remove-Item $extWebZip -Force }
if (Test-Path $extAmbientZip) { Remove-Item $extAmbientZip -Force }

Compress-Archive -Path (Join-Path $root "chrome-extension\*") -DestinationPath $extWebZip
Compress-Archive -Path (Join-Path $root "chrome-extension-ambient\*") -DestinationPath $extAmbientZip

Write-Host "Packaged extensions:"
Write-Host " - $extWebZip"
Write-Host " - $extAmbientZip"
