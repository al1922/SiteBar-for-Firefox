[CmdletBinding()]
param(
  [string]$FirefoxPath,
  [string]$ProfilePath,
  [switch]$ApprovedFromGui
)

$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$localDataRoot = Join-Path $env:LOCALAPPDATA 'SiteBar'
$manifestPath = Join-Path $localDataRoot 'install-manifest.json'
$firefoxAutoConfigSource = Join-Path $PSScriptRoot 'firefox'
$sourceChrome = Join-Path $projectRoot 'src\chrome'

function Test-IsAdministrator {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = [Security.Principal.WindowsPrincipal]::new($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Resolve-FirefoxPath {
  if ($FirefoxPath) {
    $resolved = (Resolve-Path -LiteralPath $FirefoxPath).Path
    if ([System.IO.Path]::GetFileName($resolved) -ine 'firefox.exe') {
      throw 'FirefoxPath musi wskazywać na plik firefox.exe.'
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
    throw 'Znaleziono kilka instalacji Firefoksa. Podaj właściwą ścieżkę parametrem -FirefoxPath.'
  }
  throw 'Nie znaleziono firefox.exe. Podaj jego ścieżkę parametrem -FirefoxPath.'
}

function Get-RegisteredFirefoxProfiles {
  $profilesIni = Join-Path $env:APPDATA 'Mozilla\Firefox\profiles.ini'
  if (-not (Test-Path -LiteralPath $profilesIni)) { return @() }

  $profilesRoot = Split-Path -Parent $profilesIni
  $entries = @()
  $current = $null
  foreach ($line in Get-Content -LiteralPath $profilesIni) {
    if ($line -match '^\[(Profile\d+)\]$') {
      if ($current) { $entries += $current }
      $current = @{}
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
      Join-Path $profilesRoot $entry.Path
    } else {
      $entry.Path
    }
    [pscustomobject]@{
      Name = [string]$entry.Name
      Path = [System.IO.Path]::GetFullPath($path)
    }
  }
}

if (-not (Test-IsAdministrator)) {
  throw 'Instalacja zapisuje AutoConfig w katalogu programu Firefoksa. Uruchom PowerShell jako administrator.'
}
if (@(Get-Process -Name firefox -ErrorAction SilentlyContinue).Count -gt 0) {
  throw 'Zamknij wszystkie okna i procesy Firefoksa przed instalacją.'
}
if (Test-Path -LiteralPath $manifestPath) {
  throw 'SiteBar jest już zainstalowany. Najpierw uruchom Uninstall-SiteBar.ps1, a potem instalator ponownie.'
}
if (-not (Test-Path -LiteralPath (Join-Path $sourceChrome 'sitebar.uc.js')) -or
    -not (Test-Path -LiteralPath (Join-Path $sourceChrome 'locales\sitebar-locales.js')) -or
    -not (Test-Path -LiteralPath (Join-Path $firefoxAutoConfigSource 'mozilla.cfg')) -or
    -not (Test-Path -LiteralPath (Join-Path $firefoxAutoConfigSource 'defaults\pref\autoconfig.js'))) {
  throw 'Brakuje plików źródłowych SiteBar lub szablonów AutoConfig.'
}

$firefoxExe = Resolve-FirefoxPath
$firefoxDirectory = Split-Path -Parent $firefoxExe
$autoConfigJsTarget = Join-Path $firefoxDirectory 'defaults\pref\autoconfig.js'
$mozillaCfgTarget = Join-Path $firefoxDirectory 'mozilla.cfg'
if (-not (Test-Path -LiteralPath (Split-Path -Parent $autoConfigJsTarget))) {
  throw 'Nie znaleziono defaults\pref w wybranej instalacji Firefoksa.'
}
$conflicts = @(@($autoConfigJsTarget, $mozillaCfgTarget) | Where-Object { Test-Path -LiteralPath $_ })
if ($conflicts.Count -gt 0) {
  throw "Wykryto istniejący AutoConfig. Instalator niczego nie nadpisze: $($conflicts -join ', ')"
}

if (-not $ProfilePath) {
  $ProfilePath = Join-Path $localDataRoot 'FirefoxProfile'
}
$ProfilePath = [System.IO.Path]::GetFullPath($ProfilePath)
$projectPrefix = $projectRoot.TrimEnd('\') + '\'
if ($ProfilePath.StartsWith($projectPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw 'Profil Firefoksa musi być poza folderem projektu. Wybierz osobny katalog, np. %LOCALAPPDATA%\SiteBar\FirefoxProfile.'
}
$registeredMatch = Get-RegisteredFirefoxProfiles | Where-Object {
  [string]::Equals($_.Path.TrimEnd('\'), $ProfilePath.TrimEnd('\'), [System.StringComparison]::OrdinalIgnoreCase)
} | Select-Object -First 1
if ($registeredMatch -and $registeredMatch.Name -notlike 'SiteBar*') {
  throw "Wybrany profil jest zarejestrowany jako '$($registeredMatch.Name)' i może być profilem głównym. Wybierz osobną ścieżkę -ProfilePath."
}

$profileExists = Test-Path -LiteralPath $ProfilePath
if ($profileExists -and -not (Test-Path -LiteralPath (Join-Path $ProfilePath 'prefs.js'))) {
  throw 'Wybrany katalog profilu istnieje, ale nie wygląda na profil Firefoksa. Wybierz nieistniejącą ścieżkę albo istniejący profil.'
}
$sourceIcons = @(Get-ChildItem -LiteralPath (Join-Path $sourceChrome 'icons') -File -Filter 'sitebar-*.svg')
$sourceLocale = Join-Path $sourceChrome 'locales\sitebar-locales.js'
$profileChrome = Join-Path $ProfilePath 'chrome'
$profileIconDirectory = Join-Path $profileChrome 'icons'
$profileLocaleDirectory = Join-Path $profileChrome 'locales'
$profileTargets = @((Join-Path $profileChrome 'sitebar.uc.js'), (Join-Path $profileLocaleDirectory 'sitebar-locales.js')) + @(
  $sourceIcons | ForEach-Object { Join-Path $profileIconDirectory $_.Name }
)
$profileConflicts = @($profileTargets | Where-Object { Test-Path -LiteralPath $_ })
if ($profileConflicts.Count -gt 0) {
  throw "W profilu są już pliki o nazwach używanych przez SiteBar. Instalator niczego nie nadpisze: $($profileConflicts -join ', '). Wybierz nowy profil albo usuń/przenieś te pliki samodzielnie."
}

$firefoxVersion = (Get-Item -LiteralPath $firefoxExe).VersionInfo.ProductVersion
Write-Host ''
Write-Host 'SiteBar zainstaluje się w wybranej instalacji Firefoksa:' -ForegroundColor Yellow
Write-Host "  Firefox: $firefoxExe ($firefoxVersion)"
Write-Host "  Profil SiteBar: $ProfilePath"
Write-Host '  Zmieni pliki defaults\pref\autoconfig.js oraz mozilla.cfg.'
Write-Host 'AutoConfig działa na poziomie instalacji Firefoksa, nie pojedynczego profilu.' -ForegroundColor Red
Write-Host 'Sandbox AutoConfig zostanie wyłączony dla tej instalacji. Skrypt SiteBar załaduje się tylko w profilu zawierającym chrome\sitebar.uc.js.' -ForegroundColor Red
Write-Host 'Nie uruchamiaj tego instalatora, jeśli nie akceptujesz tego zakresu.' -ForegroundColor Red
if (-not $ApprovedFromGui) {
  $confirmation = Read-Host 'Aby kontynuować, wpisz INSTALUJ'
  if ($confirmation -cne 'INSTALUJ') {
    Write-Output 'Anulowano. Nie wprowadzono zmian.'
    exit 0
  }
} else {
  Write-Output 'Installation confirmed in SiteBar Setup.'
}

if (-not $profileExists) {
  $profileParent = Split-Path -Parent $ProfilePath
  if (-not (Test-Path -LiteralPath $profileParent)) {
    $null = New-Item -ItemType Directory -Force -Path $profileParent
  }
  $profileName = 'SiteBar' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
  $createArguments = '-CreateProfile "' + $profileName + ' ' + $ProfilePath + '"'
  $creation = Start-Process -FilePath $firefoxExe -ArgumentList $createArguments -PassThru -Wait -WindowStyle Hidden
  if ($creation.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $ProfilePath)) {
    throw 'Firefox nie utworzył osobnego profilu SiteBar.'
  }
}

$siteBarDataDir = Split-Path -Parent $manifestPath
$null = New-Item -ItemType Directory -Force -Path $siteBarDataDir

$installedTargets = @()
try {
  $null = New-Item -ItemType Directory -Force -Path $profileIconDirectory
  $null = New-Item -ItemType Directory -Force -Path $profileLocaleDirectory
  $profileScriptTarget = Join-Path $profileChrome 'sitebar.uc.js'
  Copy-Item -LiteralPath (Join-Path $sourceChrome 'sitebar.uc.js') -Destination $profileScriptTarget
  $installedTargets += $profileScriptTarget
  $profileLocaleTarget = Join-Path $profileLocaleDirectory 'sitebar-locales.js'
  Copy-Item -LiteralPath $sourceLocale -Destination $profileLocaleTarget
  $installedTargets += $profileLocaleTarget
  foreach ($icon in $sourceIcons) {
    $profileIconTarget = Join-Path $profileIconDirectory $icon.Name
    Copy-Item -LiteralPath $icon.FullName -Destination $profileIconTarget
    $installedTargets += $profileIconTarget
  }

  Copy-Item -LiteralPath (Join-Path $firefoxAutoConfigSource 'defaults\pref\autoconfig.js') -Destination $autoConfigJsTarget
  $installedTargets += $autoConfigJsTarget
  Copy-Item -LiteralPath (Join-Path $firefoxAutoConfigSource 'mozilla.cfg') -Destination $mozillaCfgTarget
  $installedTargets += $mozillaCfgTarget

  [System.IO.File]::WriteAllText((Join-Path $siteBarDataDir 'firefox.path'), $firefoxExe, [System.Text.UTF8Encoding]::new($false))
  [System.IO.File]::WriteAllText((Join-Path $siteBarDataDir 'profile.path'), $ProfilePath, [System.Text.UTF8Encoding]::new($false))

  $manifest = [ordered]@{
    formatVersion = 1
    firefoxExe = $firefoxExe
    firefoxDirectory = $firefoxDirectory
    profilePath = $ProfilePath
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

Write-Output "SiteBar zainstalowany. Profil i logowania pozostają w: $ProfilePath"
Write-Output 'Uruchom launcher\SiteBarFirefoxLauncher.exe, aby otworzyć osobny profil SiteBar w zainstalowanym Firefoksie.'
