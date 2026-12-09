param(
  [string]$OutputPath
)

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

$sourcePath = Join-Path $projectRoot 'setup\SiteBarSetup.cs'
$outputPath = if ([string]::IsNullOrWhiteSpace($OutputPath)) {
  Join-Path $projectRoot 'SiteBarSetup.exe'
} elseif ([System.IO.Path]::IsPathRooted($OutputPath)) {
  [System.IO.Path]::GetFullPath($OutputPath)
} else {
  [System.IO.Path]::GetFullPath((Join-Path $projectRoot $OutputPath))
}
$outputDirectory = Split-Path -Parent $outputPath
New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
if (-not (Test-Path -LiteralPath $sourcePath)) {
  throw "Setup source file was not found: $sourcePath"
}

$references = @('/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll')
& $compiler /nologo /target:winexe $references "/out:$outputPath" $sourcePath
if ($LASTEXITCODE -ne 0) {
  throw "Could not compile: $sourcePath"
}

Write-Output 'Built SiteBar Setup.'
