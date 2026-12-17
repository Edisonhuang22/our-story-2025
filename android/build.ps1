param(
  [string]$Notes = ""
)
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $repoRoot "outputs"
$keystoreDir = Join-Path $repoRoot "work"
$keystorePath = Join-Path $keystoreDir "android-release.keystore"
$keystoreAlias = "ourstory"
$keystorePass = "ourstory2025"

$sdkRoot = if ($env:ANDROID_HOME) { $env:ANDROID_HOME }
  elseif ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT }
  elseif (Test-Path "D:\Android\SDK") { "D:\Android\SDK" }
  else { Join-Path $env:LOCALAPPDATA "Android\Sdk" }

if (-not (Test-Path $sdkRoot)) {
  throw "Android SDK not found. Set ANDROID_HOME or install Android SDK."
}

$buildToolsDir = Get-ChildItem (Join-Path $sdkRoot "build-tools") -Directory |
  Sort-Object Name -Descending | Select-Object -First 1
$platformDir = Get-ChildItem (Join-Path $sdkRoot "platforms") -Directory |
  Sort-Object Name -Descending | Select-Object -First 1

if (-not $buildToolsDir -or -not $platformDir) {
  throw "Missing build-tools or platforms in $sdkRoot"
}

$aapt2 = Join-Path $buildToolsDir.FullName "aapt2.exe"
$d8 = Join-Path $buildToolsDir.FullName "d8.bat"
$zipalign = Join-Path $buildToolsDir.FullName "zipalign.exe"
$apksigner = Join-Path $buildToolsDir.FullName "apksigner.bat"
$androidJar = Join-Path $platformDir.FullName "android.jar"

Write-Host "Using SDK: $sdkRoot ($($platformDir.Name), build-tools $($buildToolsDir.Name))"

New-Item -ItemType Directory -Force -Path $outDir, $keystoreDir | Out-Null

# Ensure persistent local release keystore exists (in gitignored work/)
if (-not (Test-Path $keystorePath)) {
  & keytool -genkeypair -v `
    -keystore $keystorePath `
    -storetype PKCS12 `
    -alias $keystoreAlias `
    -keyalg RSA `
    -keysize 2048 `
    -validity 10000 `
    -storepass $keystorePass `
    -keypass $keystorePass `
    -dname "CN=OurStory, OU=Private, O=OurStory, L=Jiangxi, ST=Jiangxi, C=CN"
  if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
}

# Use an ASCII-only staging directory because aapt2.exe on Windows cannot open non-ASCII parent paths
$stage = Join-Path $env:TEMP "ourstory-android-build"
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stage | Out-Null
Copy-Item -Path (Join-Path $PSScriptRoot "app") -Destination (Join-Path $stage "app") -Recurse
Copy-Item -Path $keystorePath -Destination (Join-Path $stage "release.keystore")

Push-Location $stage
try {
  $appDir = Join-Path $stage "app\src\main"
  $buildDir = Join-Path $stage "build"
  $genDir = Join-Path $buildDir "gen"
  $classesDir = Join-Path $buildDir "classes"
  $dexDir = Join-Path $buildDir "dex"
  New-Item -ItemType Directory -Force -Path $genDir, $classesDir, $dexDir | Out-Null

  # 1. Compile resources with aapt2
  $resZip = Join-Path $buildDir "res.zip"
  & $aapt2 compile --dir (Join-Path $appDir "res") -o $resZip
  if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

  # 2. Link resources and manifest -> base APK + R.java
  $unalignedApk = Join-Path $buildDir "app-unaligned.apk"
  & $aapt2 link `
    -I $androidJar `
    --manifest (Join-Path $appDir "AndroidManifest.xml") `
    --java $genDir `
    -o $unalignedApk `
    $resZip
  if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

  # 3. Compile Java sources targeting Java 11 bytecode
  $javaFiles = @(
    (Get-ChildItem (Join-Path $appDir "java") -Recurse -Filter "*.java").FullName
    (Get-ChildItem $genDir -Recurse -Filter "*.java").FullName
  )
  & javac --release 11 -encoding UTF-8 -classpath $androidJar -d $classesDir @javaFiles
  if ($LASTEXITCODE -ne 0) { throw "javac failed" }

  # 4. Dex bytecode with d8
  $classFiles = (Get-ChildItem $classesDir -Recurse -Filter "*.class").FullName
  & $d8 --release --min-api 26 --lib $androidJar --output $dexDir @classFiles
  if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

  # 5. Pack classes.dex into APK (uncompressed so ART can mmap directly)
  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [System.IO.Compression.ZipFile]::Open($unalignedApk, [System.IO.Compression.ZipArchiveMode]::Update)
  try {
    $dexFiles = Get-ChildItem $dexDir -Filter "*.dex"
    foreach ($dex in $dexFiles) {
      $existing = $zip.GetEntry($dex.Name)
      if ($existing) { $existing.Delete() }
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $dex.FullName, $dex.Name, [System.IO.Compression.CompressionLevel]::NoCompression) | Out-Null
    }
  } finally {
    $zip.Dispose()
  }

  # 6. Zipalign APK
  $alignedApk = Join-Path $buildDir "app-aligned.apk"
  & $zipalign -f -p 4 $unalignedApk $alignedApk
  if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

  # 7. Sign APK with apksigner (v1 + v2 + v3)
  $signedStageApk = Join-Path $buildDir "app-release.apk"
  & $apksigner sign `
    --ks (Join-Path $stage "release.keystore") `
    --ks-key-alias $keystoreAlias `
    --ks-pass "pass:$keystorePass" `
    --key-pass "pass:$keystorePass" `
    --out $signedStageApk `
    $alignedApk
  if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed" }

  & $apksigner verify --verbose $signedStageApk
  if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

  & $aapt2 dump badging $signedStageApk | Select-Object -First 8

  $manifestXml = Get-Content (Join-Path $appDir "AndroidManifest.xml") -Raw
  $verMatch = [regex]::Match($manifestXml, 'android:versionName="([^"]+)"')
  $verName = if ($verMatch.Success) { $verMatch.Groups[1].Value } else { "1.0.0" }
  $codeMatch = [regex]::Match($manifestXml, 'android:versionCode="(\d+)"')
  $verCode = if ($codeMatch.Success) { [int]$codeMatch.Groups[1].Value } else { 1 }
  $finalApk = Join-Path $outDir "大大布与小小二-v$verName.apk"
  Copy-Item -Path $signedStageApk -Destination $finalApk -Force

  # Publish latest APK + version.json into site/app/ for in-app self-update via GitHub Pages
  $siteAppDir = Join-Path $repoRoot "site\app"
  New-Item -ItemType Directory -Force -Path $siteAppDir | Out-Null
  $latestApk = Join-Path $siteAppDir "ourstory-latest.apk"
  Copy-Item -Path $signedStageApk -Destination $latestApk -Force
  $sha256 = (Get-FileHash -Path $latestApk -Algorithm SHA256).Hash.ToLowerInvariant()
  $sizeBytes = (Get-Item $latestApk).Length
  $versionMeta = [ordered]@{
    versionCode = $verCode
    versionName = $verName
    apkUrl      = "https://edisonhuang22.github.io/our-story-2025/app/ourstory-latest.apk"
    sha256      = $sha256
    sizeBytes   = $sizeBytes
    notes       = $Notes
    updatedAt   = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  }
  $versionJsonPath = Join-Path $siteAppDir "version.json"
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($versionJsonPath, ($versionMeta | ConvertTo-Json -Depth 4) + "`n", $utf8NoBom)

  $sizeKB = [Math]::Round((Get-Item $finalApk).Length / 1024, 1)
  Write-Host ""
  Write-Host "BUILD SUCCESS: $finalApk ($sizeKB KB)"
  Write-Host "PUBLISHED OTA: $latestApk (v$verName / code $verCode, sha256=$sha256)"
} finally {
  Pop-Location
  if (Test-Path $stage) { Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue }
}
