$ErrorActionPreference = 'Stop'

$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$compilerCandidates = @(
  (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
  (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
)
$compiler = $compilerCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $compiler) {
  throw 'The .NET Framework C# compiler was not found. Install the .NET Framework Developer Pack or use a prepared release package.'
}

$launchers = @(
  @{ Source = 'launcher\SiteBarLauncher.cs'; Output = 'launcher\SiteBarLauncher.exe' },
  @{ Source = 'launcher\SiteBarFirefoxLauncher.cs'; Output = 'launcher\SiteBarFirefoxLauncher.exe' },
  @{ Source = 'launcher\SiteBarSetup.cs'; Output = 'SiteBarSetup.exe' }
)

foreach ($launcher in $launchers) {
  $sourcePath = Join-Path $projectRoot $launcher.Source
  $outputPath = Join-Path $projectRoot $launcher.Output
  if (-not (Test-Path -LiteralPath $sourcePath)) {
    throw "Launcher source file was not found: $sourcePath"
  }

  $references = @('/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll')
  & $compiler /nologo /target:winexe $references "/out:$outputPath" $sourcePath
  if ($LASTEXITCODE -ne 0) {
    throw "Could not compile: $($launcher.Source)"
  }
}

Write-Output 'Built SiteBar launchers and the Setup application.'
