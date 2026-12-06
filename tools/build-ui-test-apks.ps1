param(
    [switch]$Prepare
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$variantsRoot = Join-Path $root "dist\ui-tests"
$nativeAssets = Join-Path $root "native-android\assets\public"
$dist = Join-Path $root "dist"
$baselineBackup = Join-Path $root "tools\build\ui-test-baseline.apk"
$node = (Get-Command node -ErrorAction Stop).Source
function Convert-CodePoints([int[]]$CodePoints) {
    -join ($CodePoints | ForEach-Object { [char]$_ })
}
$appBase = Convert-CodePoints @(0x5E7F, 0x5DE5, 0x8BFE, 0x8868)
$baselineApk = Join-Path $dist "$appBase-debug.apk"
$pureSuffix = "Google" + (Convert-CodePoints @(0x7EAF, 0x7248, 0x6D4B, 0x8BD5))
$hybridSuffix = "Google" + (Convert-CodePoints @(0x878D, 0x5408, 0x7248, 0x6D4B, 0x8BD5))

$variantDirsReady =
    (Test-Path -LiteralPath (Join-Path $variantsRoot "google-pure\app\index.html")) -and
    (Test-Path -LiteralPath (Join-Path $variantsRoot "google-hybrid\app\index.html"))
if ($Prepare -or !$variantDirsReady) {
    & $node (Join-Path $root "tools\prepare-ui-test-variants.js")
    if ($LASTEXITCODE -ne 0) { throw "UI variant preparation failed ($LASTEXITCODE)" }
}

if (Test-Path -LiteralPath $baselineApk) {
    Copy-Item -LiteralPath $baselineApk -Destination $baselineBackup -Force
}

$variants = @(
    @{
        Id = "google-pure"
        Label = "Google Pure"
        Apk = "$appBase-2.14.0-$pureSuffix.apk"
    },
    @{
        Id = "google-hybrid"
        Label = "Google Hybrid"
        Apk = "$appBase-2.14.0-$hybridSuffix.apk"
    }
)

$hashes = @()
try {
    foreach ($variant in $variants) {
        $appDir = Join-Path $variantsRoot "$($variant.Id)\app"
        if (!(Test-Path -LiteralPath (Join-Path $appDir "index.html"))) {
            throw "Variant app not found: $appDir. Run with -Prepare."
        }

        Write-Host ""
        Write-Host "Bundling $($variant.Label)"
        & $node (Join-Path $root "tools\bundle-web.js") `
            --app $appDir `
            --out $nativeAssets
        if ($LASTEXITCODE -ne 0) { throw "Web bundling failed for $($variant.Id)" }

        Write-Host "Building $($variant.Label)"
        & powershell -NoProfile -ExecutionPolicy Bypass `
            -File (Join-Path $root "tools\build-native-apk.ps1") `
            -SkipSync
        if ($LASTEXITCODE -ne 0) { throw "APK build failed for $($variant.Id)" }

        $target = Join-Path $variantsRoot $variant.Apk
        Copy-Item -LiteralPath $baselineApk -Destination $target -Force
        $stream = [System.IO.File]::OpenRead($target)
        try {
            $sha = [System.Security.Cryptography.SHA256]::Create()
            $hash = [System.BitConverter]::ToString(
                $sha.ComputeHash($stream)
            ).Replace("-", "")
        } finally {
            $stream.Dispose()
            if ($sha) { $sha.Dispose() }
        }
        $size = (Get-Item -LiteralPath $target).Length
        $hashes += "$hash  $($variant.Apk)"
        Write-Host "APK: $target ($size bytes)"
        Write-Host "SHA-256: $hash"
    }
} finally {
    Write-Host ""
    Write-Host "Restoring baseline WebView assets"
    & $node (Join-Path $root "tools\bundle-web.js")
    if (Test-Path -LiteralPath $baselineBackup) {
        Copy-Item -LiteralPath $baselineBackup -Destination $baselineApk -Force
        Remove-Item -LiteralPath $baselineBackup -Force
    }
}

[System.IO.File]::WriteAllLines(
    (Join-Path $variantsRoot "SHA256SUMS.txt"),
    $hashes,
    [System.Text.Encoding]::UTF8
)
Write-Host ""
Write-Host "UI test APK builds completed."
