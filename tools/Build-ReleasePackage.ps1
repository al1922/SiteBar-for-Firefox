$ErrorActionPreference = 'Stop'

$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$distRoot = [System.IO.Path]::GetFullPath((Join-Path $projectRoot 'dist'))
$packageRoot = [System.IO.Path]::GetFullPath((Join-Path $distRoot 'SiteBar-for-Firefox-Windows'))
$archivePath = Join-Path $distRoot 'SiteBar-for-Firefox-Windows.zip'

if (-not [string]::Equals((Split-Path -Parent $packageRoot), $distRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw 'The package output path must remain inside the project dist folder.'
}

& (Join-Path $projectRoot 'tools\Build-Launchers.ps1')
if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'SiteBarSetup.exe')) -or
    -not (Test-Path -LiteralPath (Join-Path $projectRoot 'launcher\SiteBarFirefoxLauncher.exe'))) {
  throw 'The Setup app or Firefox launcher was not built.'
}

if (Test-Path -LiteralPath $packageRoot) {
  Remove-Item -LiteralPath $packageRoot -Recurse -Force
}
if (Test-Path -LiteralPath $archivePath) {
  Remove-Item -LiteralPath $archivePath -Force
}
New-Item -ItemType Directory -Path $packageRoot -Force | Out-Null

foreach ($file in @('README.md', 'CHANGELOG.md', 'SiteBarSetup.exe')) {
  Copy-Item -LiteralPath (Join-Path $projectRoot $file) -Destination $packageRoot
}
foreach ($directory in @('src', 'installer')) {
  Copy-Item -LiteralPath (Join-Path $projectRoot $directory) -Destination $packageRoot -Recurse
}
$packageLauncher = Join-Path $packageRoot 'launcher'
New-Item -ItemType Directory -Path $packageLauncher -Force | Out-Null
foreach ($file in @('SiteBarFirefoxLauncher.cs', 'SiteBarFirefoxLauncher.exe', 'SiteBarSetup.cs')) {
  Copy-Item -LiteralPath (Join-Path $projectRoot "launcher\$file") -Destination $packageLauncher
}
$docsRoot = Join-Path $packageRoot 'docs'
New-Item -ItemType Directory -Path $docsRoot -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $projectRoot 'docs\INSTALLATION-FIREFOX.md') -Destination $docsRoot
Copy-Item -LiteralPath (Join-Path $projectRoot 'docs\images') -Destination $docsRoot -Recurse

Compress-Archive -Path (Join-Path $packageRoot '*') -DestinationPath $archivePath -CompressionLevel Optimal
Write-Output "Created release package: $archivePath"
