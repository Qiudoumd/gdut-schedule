param(
    [switch]$SkipSync
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$jdkRoot = Join-Path $root "tools\build\jdk"
$sdk = Join-Path $root "tools\build\android-sdk"
$buildTools = Join-Path $sdk "build-tools\36.0.0"
$androidJar = Join-Path $sdk "platforms\android-36\android.jar"
$native = Join-Path $root "native-android"
$web = Join-Path $root "app"
$out = Join-Path $root "dist"
$work = Join-Path $root "tools\build\native-package"

$jdk = Get-ChildItem -LiteralPath $jdkRoot -Directory -ErrorAction SilentlyContinue |
    Where-Object { Test-Path (Join-Path $_.FullName "bin\javac.exe") } |
    Select-Object -First 1 -ExpandProperty FullName
if (!$jdk) { throw "JDK 21 not found under: $jdkRoot" }
if (!(Test-Path $androidJar)) { throw "Android 36 platform not found: $androidJar" }

$localAppData = [Environment]::GetFolderPath("LocalApplicationData")
$safeBuildRoot = Join-Path $localAppData "Temp\gdut-schedule-android-build"
New-Item -ItemType Directory -Force -Path $safeBuildRoot | Out-Null
# Windows PowerShell 5.1 can corrupt the Chinese workspace path when it
# launches javac. Use an ASCII junction for the JDK and give the reparse
# point a moment to become visible to child processes.
$jdkLink = Join-Path $safeBuildRoot "jdk21"
$jdkLinkItem = Get-Item -LiteralPath $jdkLink -Force -ErrorAction SilentlyContinue
if ($jdkLinkItem) {
    if ($jdkLinkItem.LinkType -ne "Junction") {
        throw "Unexpected non-junction path: $jdkLink"
    }
    [System.IO.Directory]::Delete($jdkLink, $false)
}
New-Item -ItemType Junction -Path $jdkLink -Target $jdk | Out-Null
Start-Sleep -Milliseconds 750
$compileJar = Join-Path $safeBuildRoot "android-36-compile.jar"
Copy-Item -LiteralPath $androidJar -Destination $compileJar -Force

$javaExe = Join-Path $jdkLink "bin\java.exe"
$javaVersion = ""
$javaExit = 1
if (Test-Path $javaExe) {
    $previousErrorAction = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $javaVersion = & $javaExe -version 2>&1 | Out-String
    $javaExit = $LASTEXITCODE
    $ErrorActionPreference = $previousErrorAction
}
if ($javaExit -ne 0 -or $javaVersion -notmatch 'version "21(\.|")') {
    throw "The configured JDK is not Java 21. Set up JDK 21 at $jdkRoot.`n$javaVersion"
}

if (!$SkipSync) {
    $webAssets = Join-Path $native "assets\public"

    $bundleScript = Join-Path $root "tools\bundle-web.js"
    & (Get-Command node -ErrorAction Stop).Source $bundleScript
    if ($LASTEXITCODE -ne 0) { throw "Web asset bundling failed ($LASTEXITCODE)" }
}

if (Test-Path $work) { Remove-Item -LiteralPath $work -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $work "compiled") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $work "classes") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $work "dex") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $work "gen") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $work "package") | Out-Null
New-Item -ItemType Directory -Force -Path $out | Out-Null

$env:JAVA_HOME = $jdkLink
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk
$env:PATH = "$jdkLink\bin;$sdk\platform-tools;$env:PATH"

$aapt2 = Join-Path $buildTools "aapt2.exe"
$aapt = Join-Path $buildTools "aapt.exe"
$zipalign = Join-Path $buildTools "zipalign.exe"
$apksigner = Join-Path $buildTools "apksigner.bat"
$d8 = Join-Path $buildTools "d8.bat"
$manifest = Join-Path $native "AndroidManifest.xml"
$res = Join-Path $native "res"
$compiled = Join-Path $work "compiled\resources.zip"
$unsigned = Join-Path $work "package\unsigned.apk"
$aligned = Join-Path $work "package\aligned.apk"
$signed = Join-Path $out "广工课表-debug.apk"
$keystore = Join-Path $root "tools\build\debug.keystore"

Write-Host "[1/6] Compiling Android resources"
Push-Location $root
try {
    & $aapt2 compile --dir "native-android\res" -o "tools\build\native-package\compiled\resources.zip"
    $compileExit = $LASTEXITCODE
} finally {
    Pop-Location
}
if ($compileExit -ne 0) { throw "aapt2 compile failed ($compileExit)" }

Write-Host "[2/6] Linking resources and generating R.java"
$isReleaseBuild = [bool]($env:GDUT_RELEASE_KEYSTORE -and (Test-Path $env:GDUT_RELEASE_KEYSTORE))
$linkManifest = $manifest
$aaptLinkExtra = @()
if (!$isReleaseBuild) {
    $debugManifest = Join-Path $work "AndroidManifest.debug.xml"
    $manifestRaw = [System.IO.File]::ReadAllText($manifest, (New-Object System.Text.UTF8Encoding($false)))
    $manifestDebug = $manifestRaw.Replace(
        'android:authorities="edu.gdut.schedule.updateprovider"',
        'android:authorities="edu.gdut.schedule.debug.updateprovider"'
    ).Replace(
        'android:label="@string/app_name"',
        'android:label="广工课表(测试)"'
    )
    [System.IO.File]::WriteAllText($debugManifest, $manifestDebug, (New-Object System.Text.UTF8Encoding($false)))
    $linkManifest = $debugManifest
    $aaptLinkExtra = @("--rename-manifest-package", "edu.gdut.schedule.debug")
}
Push-Location $root
try {
    & $aapt2 link `
    -o $unsigned `
    -I $androidJar `
    --manifest $linkManifest `
    --java (Join-Path $work "gen") `
    --auto-add-overlay `
    @aaptLinkExtra `
    $compiled
    $linkExit = $LASTEXITCODE
} finally {
    Pop-Location
}
if ($linkExit -ne 0) { throw "aapt2 link failed ($linkExit)" }

Write-Host "[3/6] Compiling Java"
$safeSources = Join-Path $safeBuildRoot "java-src"
$safeGenerated = Join-Path $safeBuildRoot "java-gen"
if (Test-Path $safeSources) { Remove-Item -LiteralPath $safeSources -Recurse -Force }
if (Test-Path $safeGenerated) { Remove-Item -LiteralPath $safeGenerated -Recurse -Force }
New-Item -ItemType Directory -Force -Path $safeSources | Out-Null
New-Item -ItemType Directory -Force -Path $safeGenerated | Out-Null
Copy-Item -Path (Join-Path $native "src\*") -Destination $safeSources -Recurse -Force
Copy-Item -Path (Join-Path $work "gen\*") -Destination $safeGenerated -Recurse -Force
$javaSources = @(
    (Get-ChildItem $safeSources -Recurse -Filter *.java | Select-Object -ExpandProperty FullName)
)
$generated = @(
    (Get-ChildItem $safeGenerated -Recurse -Filter *.java | Select-Object -ExpandProperty FullName)
)
$javacStdout = Join-Path $work "javac.stdout.log"
$javacStderr = Join-Path $work "javac.stderr.log"
$javacOutput = Join-Path $safeBuildRoot "classes"
if (Test-Path $javacOutput) { Remove-Item -LiteralPath $javacOutput -Recurse -Force }
New-Item -ItemType Directory -Force -Path $javacOutput | Out-Null
$quoteRsp = { param($v) '"' + ($v -replace '\\', '\\' -replace '"', '\"') + '"' }
$javacArgs = @(
    "-source", "8",
    "-target", "8",
    "-Xlint:-options",
    "-cp", (& $quoteRsp $compileJar),
    "-d", (& $quoteRsp $javacOutput)
) + @($javaSources + $generated | ForEach-Object { & $quoteRsp $_ })
$javacRsp = Join-Path $safeBuildRoot "javac.rsp"
[System.IO.File]::WriteAllLines($javacRsp, $javacArgs, (New-Object System.Text.UTF8Encoding($false)))
Start-Sleep -Milliseconds 250
$previousErrorAction = $ErrorActionPreference
$ErrorActionPreference = "Continue"
try {
    $javacExe = Join-Path $jdkLink "bin\javac.exe"
    $compileBatch = Join-Path $safeBuildRoot "compile.cmd"
    [System.IO.File]::WriteAllText(
        $compileBatch,
        "@echo off`nchcp 65001 >nul`ncd /d `"$safeBuildRoot`"`n" +
            ('"{0}" @"{1}"' -f $javacExe, $javacRsp) + "`n",
        (New-Object System.Text.UTF8Encoding($false))
    )
    & cmd.exe /d /s /c $compileBatch 1> $javacStdout 2> $javacStderr
    $javacExit = $LASTEXITCODE
    for ($attempt = 2; $attempt -le 4 -and $javacExit -ne 0; $attempt += 1) {
        Start-Sleep -Seconds 2
        & cmd.exe /d /s /c $compileBatch 1> $javacStdout 2> $javacStderr
        $javacExit = $LASTEXITCODE
    }
} finally {
    $ErrorActionPreference = $previousErrorAction
}
if ($javacExit -ne 0) { throw "javac failed ($javacExit)" }

$debugKeytool = Join-Path $jdkLink "bin\keytool.exe"
$debugJarsigner = Join-Path $jdkLink "bin\jarsigner.exe"
if (!(Test-Path $debugKeytool) -or !(Test-Path $debugJarsigner)) {
    throw "The configured JDK is missing keytool or jarsigner"
}

Write-Host "[4/6] Dexing Java classes"
$classFiles = @(
    (Get-ChildItem $javacOutput -Recurse -Filter *.class | Select-Object -ExpandProperty FullName)
)
$d8Args = @()
if ($isReleaseBuild) { $d8Args += "--release" }
$d8Args += @("--lib", $compileJar, "--min-api", "24", "--output", (Join-Path $work "dex"))
& $d8 @d8Args $classFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

Write-Host "[5/6] Adding dex and assets"
Copy-Item -LiteralPath (Join-Path $work "dex\classes.dex") -Destination (Join-Path $work "package\classes.dex")
Push-Location (Join-Path $work "package")
try {
    & $aapt add $unsigned classes.dex
    if ($LASTEXITCODE -ne 0) { throw "aapt add classes.dex failed" }
} finally {
    Pop-Location
}

$assetsRoot = Split-Path -Parent $native
Push-Location $native
try {
    $assetFiles = Get-ChildItem "assets" -Recurse -File
    foreach ($file in $assetFiles) {
        $relative = $file.FullName.Substring((Get-Location).Path.Length + 1).Replace("\", "/")
        & $aapt add $unsigned $relative
        if ($LASTEXITCODE -ne 0) { throw "aapt add $relative failed" }
    }
} finally {
    Pop-Location
}

Write-Host "[6/6] Aligning and signing"
& $zipalign -f 4 $unsigned $aligned
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

$releaseKeystore = $env:GDUT_RELEASE_KEYSTORE
if ($releaseKeystore -and (Test-Path $releaseKeystore)) {
    $signKeystore = $releaseKeystore
    $signStorePass = if ($env:GDUT_RELEASE_STOREPASS) { $env:GDUT_RELEASE_STOREPASS } else { throw "GDUT_RELEASE_STOREPASS is required for release signing" }
    $signKeyPass = if ($env:GDUT_RELEASE_KEYPASS) { $env:GDUT_RELEASE_KEYPASS } else { $signStorePass }
    $signArgs = @("--ks", $signKeystore, "--ks-pass", "env:GDUT_RELEASE_STOREPASS", "--key-pass", $(if ($env:GDUT_RELEASE_KEYPASS) { "env:GDUT_RELEASE_KEYPASS" } else { "env:GDUT_RELEASE_STOREPASS" }))
    if ($env:GDUT_RELEASE_ALIAS) {
        $signArgs += @("--ks-key-alias", $env:GDUT_RELEASE_ALIAS)
    }
    $signed = Join-Path $out "广工课表-release.apk"
} else {
    if (!(Test-Path $keystore)) {
        & $debugKeytool `
            -genkeypair `
            -keystore $keystore `
            -storepass android `
            -keypass android `
            -alias androiddebugkey `
            -keyalg RSA `
            -keysize 2048 `
            -validity 10000 `
            -dname "CN=GDUT Schedule,O=GDUT,C=CN"
        if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
    }
    $signArgs = @("--ks", $keystore, "--ks-pass", "pass:android", "--key-pass", "pass:android")
}

Remove-Item -LiteralPath $signed -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath "$signed.idsig" -Force -ErrorAction SilentlyContinue

& $apksigner sign @signArgs --out $signed $aligned
if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed" }

& $apksigner verify --verbose $signed
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

Write-Host ""
Write-Host "APK: $signed"
Get-Item -LiteralPath $signed | Select-Object FullName, Length, LastWriteTime
