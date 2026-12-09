[CmdletBinding()]
param([switch]$ApprovedFromGui)

$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$localDataRoot = Join-Path $env:LOCALAPPDATA 'SiteBar'
$manifestPath = Join-Path $localDataRoot 'install-manifest.json'

function Test-IsAdministrator {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = [Security.Principal.WindowsPrincipal]::new($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-IsAdministrator)) {
  throw 'Uninstalling removes Firefox startup files. Run Setup with administrator approval.'
}
if (@(Get-Process -Name firefox -ErrorAction SilentlyContinue).Count -gt 0) {
  throw 'Close all Firefox windows before uninstalling SiteBar.'
}
if (-not (Test-Path -LiteralPath $manifestPath)) {
  throw "The SiteBar installation manifest was not found: $manifestPath"
}

$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$firefoxDirectory = [System.IO.Path]::GetFullPath([string]$manifest.firefoxDirectory)
$firefoxExe = [System.IO.Path]::GetFullPath([string]$manifest.firefoxExe)
if ([System.IO.Path]::GetFileName($firefoxExe) -ine 'firefox.exe' -or
    -not [string]::Equals((Split-Path -Parent $firefoxExe), $firefoxDirectory, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw 'The installation manifest does not point to a valid Firefox folder. No changes were made.'
}
$profilePathValues = if ($manifest.profilePaths) { @($manifest.profilePaths) } else { @($manifest.profilePath) }
$profilePaths = @($profilePathValues | Where-Object { $_ } | ForEach-Object { [System.IO.Path]::GetFullPath([string]$_) } | Select-Object -Unique)
$globalFiles = @(
  [pscustomobject]@{
    Path = Join-Path $firefoxDirectory 'defaults\pref\autoconfig.js'
    Hash = [string]($manifest.installedFiles | Where-Object relativePath -eq 'defaults\pref\autoconfig.js' | Select-Object -ExpandProperty sha256 -First 1)
  },
  [pscustomobject]@{
    Path = Join-Path $firefoxDirectory 'mozilla.cfg'
    Hash = [string]($manifest.installedFiles | Where-Object relativePath -eq 'mozilla.cfg' | Select-Object -ExpandProperty sha256 -First 1)
  }
)

$modifiedGlobalFiles = @()
foreach ($file in $globalFiles) {
  if (-not (Test-Path -LiteralPath $file.Path)) { continue }
  if (-not $file.Hash -or (Get-FileHash -LiteralPath $file.Path -Algorithm SHA256).Hash -ne $file.Hash) {
    $modifiedGlobalFiles += $file.Path
  }
}

Write-Host ''
Write-Host 'Setup will remove only Firefox startup files that still match the SiteBar manifest.' -ForegroundColor Cyan
Write-Host "Firefox profiles and their data will be kept: $($profilePaths -join '; ')"
if ($modifiedGlobalFiles.Count -gt 0) {
  Write-Host 'These files were changed after installation and will be kept:' -ForegroundColor Yellow
  $modifiedGlobalFiles | ForEach-Object { Write-Host "  $_" }
}
if (-not $ApprovedFromGui) {
  $confirmation = Read-Host 'Type REMOVE to continue'
  if ($confirmation -cne 'REMOVE') {
    Write-Output 'Canceled. No changes were made.'
    exit 0
  }
} else {
  Write-Output 'Uninstallation confirmed in SiteBar Setup.'
}

foreach ($file in $globalFiles) {
  if (-not (Test-Path -LiteralPath $file.Path)) { continue }
  $currentHash = (Get-FileHash -LiteralPath $file.Path -Algorithm SHA256).Hash
  if ($file.Hash -and $currentHash -eq $file.Hash) {
    Remove-Item -LiteralPath $file.Path -Force
    Write-Output "Removed: $($file.Path)"
  } else {
    Write-Warning "Kept modified file: $($file.Path)"
  }
}

$sourceChrome = Join-Path $projectRoot 'src\chrome'
foreach ($profilePath in $profilePaths) {
  $profileChrome = Join-Path $profilePath 'chrome'
  $profileFiles = @()
  $sourceScript = Join-Path $sourceChrome 'sitebar.uc.js'
  if (Test-Path -LiteralPath $sourceScript) {
    $profileFiles += [pscustomobject]@{ Source = $sourceScript; Target = (Join-Path $profileChrome 'sitebar.uc.js') }
  }
  $sourceLocale = Join-Path $sourceChrome 'locales\sitebar-locales.js'
  if (Test-Path -LiteralPath $sourceLocale) {
    $profileFiles += [pscustomobject]@{ Source = $sourceLocale; Target = (Join-Path (Join-Path $profileChrome 'locales') 'sitebar-locales.js') }
  }
  $sourceModules = Join-Path $sourceChrome 'modules'
  if (Test-Path -LiteralPath $sourceModules) {
    foreach ($module in Get-ChildItem -LiteralPath $sourceModules -File -Filter '*.js') {
      $profileFiles += [pscustomobject]@{ Source = $module.FullName; Target = (Join-Path (Join-Path $profileChrome 'modules') $module.Name) }
    }
  }
  $sourceIcons = Join-Path $sourceChrome 'icons'
  if (Test-Path -LiteralPath $sourceIcons) {
    foreach ($icon in Get-ChildItem -LiteralPath $sourceIcons -File -Filter 'sitebar-*.svg') {
      $profileFiles += [pscustomobject]@{ Source = $icon.FullName; Target = (Join-Path (Join-Path $profileChrome 'icons') $icon.Name) }
    }
  }
  foreach ($file in $profileFiles) {
    if (-not (Test-Path -LiteralPath $file.Target)) { continue }
    $sourceHash = (Get-FileHash -LiteralPath $file.Source -Algorithm SHA256).Hash
    $targetHash = (Get-FileHash -LiteralPath $file.Target -Algorithm SHA256).Hash
    if ($sourceHash -eq $targetHash) {
      Remove-Item -LiteralPath $file.Target -Force
    } else {
      Write-Warning "Kept modified profile file: $($file.Target)"
    }
  }

  $userJsPath = Join-Path $profilePath 'user.js'
  if (Test-Path -LiteralPath $userJsPath) {
    $userJs = [System.IO.File]::ReadAllText($userJsPath)
    $beginMarker = '// BEGIN SITEBAR MANAGED LOCALE'
    $endMarker = '// END SITEBAR MANAGED LOCALE'
    $beginIndex = $userJs.IndexOf($beginMarker, [System.StringComparison]::Ordinal)
    $endIndex = if ($beginIndex -ge 0) {
      $userJs.IndexOf($endMarker, $beginIndex + $beginMarker.Length, [System.StringComparison]::Ordinal)
    } else { -1 }
    if ($beginIndex -ge 0 -and $endIndex -ge 0) {
      $endIndex += $endMarker.Length
      $userJs = $userJs.Substring(0, $beginIndex) + $userJs.Substring($endIndex)
      [System.IO.File]::WriteAllText($userJsPath, $userJs, [System.Text.UTF8Encoding]::new($false))
      Write-Output "Removed the old SiteBar language override from $profilePath."
    }
  }
}

if ($modifiedGlobalFiles.Count -eq 0) {
  Remove-Item -LiteralPath $manifestPath -Force
  foreach ($pathFile in @((Join-Path $localDataRoot 'firefox.path'), (Join-Path $localDataRoot 'profile.path'), (Join-Path $localDataRoot 'profiles.path'))) {
    if (Test-Path -LiteralPath $pathFile) { Remove-Item -LiteralPath $pathFile -Force }
  }
  Write-Output 'SiteBar was removed. Firefox profile data was kept.'
} else {
  Write-Warning "The manifest was kept at $manifestPath because modified Firefox startup files need manual review."
}
