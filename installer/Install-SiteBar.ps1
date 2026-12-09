[CmdletBinding()]
param(
  [string]$FirefoxPath,
  [string]$ProfilePath,
  [switch]$AllProfiles,
  [switch]$ApprovedFromGui
)

$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$localDataRoot = Join-Path $env:LOCALAPPDATA 'SiteBar'
$manifestPath = Join-Path $localDataRoot 'install-manifest.json'
$firefoxAutoConfigSource = Join-Path $PSScriptRoot 'firefox'
$sourceChrome = Join-Path $projectRoot 'src\chrome'
$sourceModules = Join-Path $sourceChrome 'modules'
$sourceModuleFiles = if (Test-Path -LiteralPath $sourceModules -PathType Container) {
  @(Get-ChildItem -LiteralPath $sourceModules -File -Filter '*.js' | Sort-Object Name)
} else {
  @()
}
$requiredModuleNames = @('core.js', 'cards.js', 'toolbar.js', 'notifications.js', 'card-editor.js')
$missingModuleNames = @($requiredModuleNames | Where-Object {
  -not (Test-Path -LiteralPath (Join-Path $sourceModules $_) -PathType Leaf)
})

function Test-IsAdministrator {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = [Security.Principal.WindowsPrincipal]::new($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Resolve-FirefoxPath {
  if ($FirefoxPath) {
    $resolved = (Resolve-Path -LiteralPath $FirefoxPath).Path
    if ([System.IO.Path]::GetFileName($resolved) -ine 'firefox.exe') {
      throw 'FirefoxPath must point to a file named firefox.exe.'
    }
    return $resolved
  }

  $candidates = @(
    (Join-Path $env:ProgramFiles 'Mozilla Firefox\firefox.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Mozilla Firefox\firefox.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Mozilla Firefox\firefox.exe')
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }

  if ($candidates.Count -eq 1) { return (Resolve-Path -LiteralPath $candidates[0]).Path }
  if ($candidates.Count -gt 1) {
    throw 'More than one Firefox installation was found. Specify the correct path with -FirefoxPath.'
  }
  throw 'Firefox was not found. Specify the path to firefox.exe with -FirefoxPath.'
}

function Get-RegisteredFirefoxProfiles {
  $profilesIni = Join-Path $env:APPDATA 'Mozilla\Firefox\profiles.ini'
  if (-not (Test-Path -LiteralPath $profilesIni)) { return @() }

  $profilesRoot = Split-Path -Parent $profilesIni
  $entries = @()
  $current = $null
  foreach ($line in Get-Content -LiteralPath $profilesIni) {
    if ($line -match '^\[([^\]]+)\]$') {
      if ($current) { $entries += $current }
      $current = if ($matches[1] -match '^Profile\d+$') { @{} } else { $null }
      continue
    }
    if ($current -and $line -match '^([^=]+)=(.*)$') {
      $current[$matches[1]] = $matches[2]
    }
  }
  if ($current) { $entries += $current }

  foreach ($entry in $entries) {
    if (-not $entry.Path) { continue }
    $path = if ($entry.IsRelative -eq '1') {
      Join-Path $profilesRoot ([string]$entry.Path -replace '/', '\')
    } else {
      [string]$entry.Path
    }
    $resolvedPath = [System.IO.Path]::GetFullPath($path)
    if (-not (Test-Path -LiteralPath $resolvedPath -PathType Container) -or
        -not (Test-Path -LiteralPath (Join-Path $resolvedPath 'prefs.js') -PathType Leaf)) { continue }
    $profileName = if ($entry.Name) { [string]$entry.Name } else { Split-Path -Leaf $resolvedPath }
    [pscustomobject]@{
      Name = $profileName
      Path = $resolvedPath
      IsDefault = $entry.Default -eq '1'
    }
  }
}

if (-not (Test-IsAdministrator)) {
  throw 'Installation writes Firefox startup files. Run Setup with administrator approval.'
}
if (@(Get-Process -Name firefox -ErrorAction SilentlyContinue).Count -gt 0) {
  throw 'Close all Firefox windows before installing SiteBar.'
}
if (Test-Path -LiteralPath $manifestPath) {
  throw 'SiteBar is already installed. Uninstall it before running Setup again.'
}
if (-not (Test-Path -LiteralPath (Join-Path $sourceChrome 'sitebar.uc.js')) -or
    -not (Test-Path -LiteralPath (Join-Path $sourceChrome 'locales\sitebar-locales.js')) -or
    $sourceModuleFiles.Count -eq 0 -or $missingModuleNames.Count -gt 0 -or
    -not (Test-Path -LiteralPath (Join-Path $firefoxAutoConfigSource 'mozilla.cfg')) -or
    -not (Test-Path -LiteralPath (Join-Path $firefoxAutoConfigSource 'defaults\pref\autoconfig.js'))) {
  throw 'Required SiteBar or Firefox startup files are missing from the package.'
}

$firefoxExe = Resolve-FirefoxPath
$firefoxDirectory = Split-Path -Parent $firefoxExe
$autoConfigJsTarget = Join-Path $firefoxDirectory 'defaults\pref\autoconfig.js'
$mozillaCfgTarget = Join-Path $firefoxDirectory 'mozilla.cfg'
if (-not (Test-Path -LiteralPath (Split-Path -Parent $autoConfigJsTarget))) {
  throw 'The selected Firefox installation does not contain defaults\pref.'
}
$conflicts = @(@($autoConfigJsTarget, $mozillaCfgTarget) | Where-Object { Test-Path -LiteralPath $_ })
if ($conflicts.Count -gt 0) {
  throw "Firefox already has startup configuration files. Setup will not replace them: $($conflicts -join ', ')"
}

$projectPrefix = $projectRoot.TrimEnd('\') + '\'
if ($AllProfiles) {
  $ProfilePaths = @(Get-RegisteredFirefoxProfiles | Sort-Object @{ Expression = 'IsDefault'; Descending = $true }, Name | Select-Object -ExpandProperty Path)
  if ($ProfilePaths.Count -eq 0) {
    throw 'No existing Firefox profiles were found in this Windows account.'
  }
} else {
  if (-not $ProfilePath) {
    throw 'Select an existing Firefox profile and pass its folder with -ProfilePath.'
  }
  $ProfilePaths = @([System.IO.Path]::GetFullPath($ProfilePath))
}
$ProfilePaths = @($ProfilePaths | Select-Object -Unique)
foreach ($candidateProfilePath in $ProfilePaths) {
  if ($candidateProfilePath.StartsWith($projectPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw 'A Firefox profile must be outside the SiteBar project folder.'
  }
  if (-not (Test-Path -LiteralPath $candidateProfilePath -PathType Container) -or
      -not (Test-Path -LiteralPath (Join-Path $candidateProfilePath 'prefs.js') -PathType Leaf)) {
    throw "The selected folder is not an existing Firefox profile (prefs.js was not found): $candidateProfilePath"
  }
}
$ProfilePath = $ProfilePaths[0]
$sourceIcons = @(Get-ChildItem -LiteralPath (Join-Path $sourceChrome 'icons') -File -Filter 'sitebar-*.svg')
$sourceLocale = Join-Path $sourceChrome 'locales\sitebar-locales.js'
$profileTargets = @()
foreach ($candidateProfilePath in $ProfilePaths) {
  $candidateChrome = Join-Path $candidateProfilePath 'chrome'
  $candidateIconDirectory = Join-Path $candidateChrome 'icons'
  $candidateLocaleDirectory = Join-Path $candidateChrome 'locales'
  $profileTargets += (Join-Path $candidateChrome 'sitebar.uc.js')
  $profileTargets += (Join-Path $candidateLocaleDirectory 'sitebar-locales.js')
  $profileTargets += @($sourceIcons | ForEach-Object { Join-Path $candidateIconDirectory $_.Name })
  $candidateModuleDirectory = Join-Path $candidateChrome 'modules'
  $profileTargets += @($sourceModuleFiles | ForEach-Object { Join-Path $candidateModuleDirectory $_.Name })
}
$profileConflicts = @($profileTargets | Where-Object { Test-Path -LiteralPath $_ })
if ($profileConflicts.Count -gt 0) {
  throw "A selected profile already contains files used by SiteBar. Nothing was overwritten: $($profileConflicts -join ', '). Choose another profile or remove the conflicting files yourself."
}

$firefoxVersion = (Get-Item -LiteralPath $firefoxExe).VersionInfo.ProductVersion
Write-Host ''
Write-Host 'SiteBar will be installed in this Firefox installation:' -ForegroundColor Cyan
Write-Host "  Firefox: $firefoxExe ($firefoxVersion)"
Write-Host "  Firefox profile(s): $($ProfilePaths -join '; ')"
Write-Host '  Setup updates Firefox startup files and adds SiteBar to the selected profile(s).'
Write-Host '  Your profile data stays unchanged. Existing startup files are never replaced.'
if (-not $ApprovedFromGui) {
  $confirmation = Read-Host 'Type INSTALL to continue'
  if ($confirmation -cne 'INSTALL') {
    Write-Output 'Canceled. No changes were made.'
    exit 0
  }
} else {
  Write-Output 'Installation confirmed in SiteBar Setup.'
}

$siteBarDataDir = Split-Path -Parent $manifestPath
$null = New-Item -ItemType Directory -Force -Path $siteBarDataDir

$installedTargets = @()
try {
  foreach ($candidateProfilePath in $ProfilePaths) {
    $candidateChrome = Join-Path $candidateProfilePath 'chrome'
    $candidateIconDirectory = Join-Path $candidateChrome 'icons'
    $candidateLocaleDirectory = Join-Path $candidateChrome 'locales'
    $candidateModuleDirectory = Join-Path $candidateChrome 'modules'
    $null = New-Item -ItemType Directory -Force -Path $candidateIconDirectory
    $null = New-Item -ItemType Directory -Force -Path $candidateLocaleDirectory
    $null = New-Item -ItemType Directory -Force -Path $candidateModuleDirectory
    $profileScriptTarget = Join-Path $candidateChrome 'sitebar.uc.js'
    Copy-Item -LiteralPath (Join-Path $sourceChrome 'sitebar.uc.js') -Destination $profileScriptTarget
    $installedTargets += $profileScriptTarget
    $profileLocaleTarget = Join-Path $candidateLocaleDirectory 'sitebar-locales.js'
    Copy-Item -LiteralPath $sourceLocale -Destination $profileLocaleTarget
    $installedTargets += $profileLocaleTarget
    foreach ($module in $sourceModuleFiles) {
      $profileModuleTarget = Join-Path $candidateModuleDirectory $module.Name
      Copy-Item -LiteralPath $module.FullName -Destination $profileModuleTarget
      $installedTargets += $profileModuleTarget
    }
    foreach ($icon in $sourceIcons) {
      $profileIconTarget = Join-Path $candidateIconDirectory $icon.Name
      Copy-Item -LiteralPath $icon.FullName -Destination $profileIconTarget
      $installedTargets += $profileIconTarget
    }
  }

  Copy-Item -LiteralPath (Join-Path $firefoxAutoConfigSource 'defaults\pref\autoconfig.js') -Destination $autoConfigJsTarget
  $installedTargets += $autoConfigJsTarget
  Copy-Item -LiteralPath (Join-Path $firefoxAutoConfigSource 'mozilla.cfg') -Destination $mozillaCfgTarget
  $installedTargets += $mozillaCfgTarget

  $firefoxPathFile = Join-Path $siteBarDataDir 'firefox.path'
  $profilePathFile = Join-Path $siteBarDataDir 'profile.path'
  $profilePathsFile = Join-Path $siteBarDataDir 'profiles.path'
  [System.IO.File]::WriteAllText($firefoxPathFile, $firefoxExe, [System.Text.UTF8Encoding]::new($false))
  $installedTargets += $firefoxPathFile
  [System.IO.File]::WriteAllText($profilePathFile, $ProfilePath, [System.Text.UTF8Encoding]::new($false))
  $installedTargets += $profilePathFile
  [System.IO.File]::WriteAllText($profilePathsFile, (($ProfilePaths -join [Environment]::NewLine) + [Environment]::NewLine), [System.Text.UTF8Encoding]::new($false))
  $installedTargets += $profilePathsFile

  $manifest = [ordered]@{
    formatVersion = 1
    firefoxExe = $firefoxExe
    firefoxDirectory = $firefoxDirectory
    profilePath = $ProfilePath
    profilePaths = @($ProfilePaths)
    installedFiles = @(
      [ordered]@{ relativePath = 'defaults\pref\autoconfig.js'; sha256 = (Get-FileHash -LiteralPath $autoConfigJsTarget -Algorithm SHA256).Hash },
      [ordered]@{ relativePath = 'mozilla.cfg'; sha256 = (Get-FileHash -LiteralPath $mozillaCfgTarget -Algorithm SHA256).Hash }
    )
  }
  $manifestJson = $manifest | ConvertTo-Json -Depth 4
  [System.IO.File]::WriteAllText($manifestPath, $manifestJson, [System.Text.UTF8Encoding]::new($false))
} catch {
  foreach ($target in $installedTargets) {
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Force }
  }
  throw
}

Write-Output "SiteBar installed in Firefox profile(s): $($ProfilePaths -join '; ')"
Write-Output 'SiteBar loads automatically whenever Firefox opens one of the selected profiles.'
