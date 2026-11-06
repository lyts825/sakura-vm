$ErrorActionPreference = 'Stop'

# Pin both native build targets; hosted runners do not guarantee an i686 compiler.
$ciRunner = $env:GITHUB_ACTIONS -eq 'true'
$repoRoot = Split-Path $PSScriptRoot -Parent
$archiveTool = Join-Path $env:ProgramFiles '7-Zip/7z.exe'
if (-not (Test-Path -LiteralPath $archiveTool)) {
    $archiveTool = Join-Path $repoRoot '.tools/7zip/7z.exe'
}
$releaseUrl = 'https://api.github.com/repos/brechtsanders/winlibs_mingw/releases/assets'
$toolchains = @(
    @{
        Asset = 'winlibs-x86_64-posix-seh-gcc-16.2.0-mingw-w64ucrt-14.0.0-r3.7z'
        AssetId = 653603118
        Sha256 = 'db014a73b71907c6c778fd1c938056cddcae9023f89f8dfff7783d9e45baf975'
        Directory = 'mingw64'
        Target = 'x86_64-w64-mingw32'
        Variable = 'SAKURA_NATIVE_CLIPBOARD_CXX'
    },
    @{
        Asset = 'winlibs-i686-posix-dwarf-gcc-16.2.0-mingw-w64ucrt-14.0.0-r3.7z'
        AssetId = 653515937
        Sha256 = 'e7579b167bce7f16358874133eac11dc369eb02f1735ec33695d4f5b0da77fda'
        Directory = 'mingw32'
        Target = 'i686-w64-mingw32'
        Variable = 'SAKURA_NATIVE_CLIPBOARD_CXX32'
    }
)
foreach ($toolchain in $toolchains) {
    $toolRoot = if ($ciRunner) { Join-Path $env:RUNNER_TEMP 'sakura-mingw-16.2.0' }
        else { Join-Path $repoRoot ('.tools/' + $toolchain.Directory + '-16.2.0') }
    $compiler = Join-Path $toolRoot "$($toolchain.Directory)/bin/g++.exe"
    if (-not $ciRunner) {
        $configured = [Environment]::GetEnvironmentVariable($toolchain.Variable)
        $localCompiler = if ($configured) { $configured } else { $compiler }
        if (Test-Path -LiteralPath $localCompiler) {
            $target = & $localCompiler -dumpmachine
            if ($LASTEXITCODE -eq 0 -and $target.Trim() -eq $toolchain.Target) { continue }
        }
        if ($configured) { throw "Invalid compiler override: $($toolchain.Variable)" }
    }
    if (-not (Test-Path -LiteralPath $archiveTool)) { throw 'Run npm run setup first, or install 7-Zip.' }
    New-Item -ItemType Directory -Path $toolRoot -Force | Out-Null
    $archive = Join-Path $toolRoot $toolchain.Asset
    & node (Join-Path $PSScriptRoot 'download-asset.mjs') "$releaseUrl/$($toolchain.AssetId)" $archive $toolchain.Sha256
    if ($LASTEXITCODE -ne 0) { throw "Compiler download failed ($LASTEXITCODE): $($toolchain.Asset)" }
    & $archiveTool x $archive "-o$toolRoot" -y -bso0
    if ($LASTEXITCODE -ne 0) { throw 'Compiler extraction failed.' }
    $compiler = Join-Path $toolRoot "$($toolchain.Directory)/bin/g++.exe"
    $target = & $compiler -dumpmachine
    if ($LASTEXITCODE -ne 0 -or $target.Trim() -ne $toolchain.Target) {
        throw "Compiler target mismatch: $($toolchain.Directory)"
    }
    if ($ciRunner) { "$($toolchain.Variable)=$compiler" | Out-File -FilePath $env:GITHUB_ENV -Encoding utf8 -Append }
}
