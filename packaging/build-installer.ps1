$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

Write-Host "[1/5] Build del frontend React (client/dist)..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) {
  throw "Build del client fallita."
}

$IcoPath = Join-Path $PSScriptRoot "logo.ico"
$LogoPng = Join-Path $RootDir "logo.png"

Write-Host "[2/5] Generazione icona Windows (packaging/logo.ico)..." -ForegroundColor Cyan
if (-not (Test-Path $LogoPng)) {
  throw "logo.png non trovato nella root del progetto."
}

Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile($LogoPng)
try {
  $sizes = @(16, 32, 48, 64, 128, 256)
  $pngFrames = New-Object System.Collections.Generic.List[byte[]]

  foreach ($sz in $sizes) {
    $bmp = New-Object System.Drawing.Bitmap($sz, $sz)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $ms = New-Object System.IO.MemoryStream
    try {
      $g.Clear([System.Drawing.Color]::White)
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
      $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

      $maxDim = $sz * 0.84
      $scale = [Math]::Min($maxDim / $src.Width, $maxDim / $src.Height)
      $w = [int][Math]::Round($src.Width * $scale)
      $h = [int][Math]::Round($src.Height * $scale)
      $x = [int][Math]::Floor(($sz - $w) / 2.0)
      $y = [int][Math]::Floor(($sz - $h) / 2.0)
      $g.DrawImage($src, $x, $y, $w, $h)

      $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
      $pngFrames.Add($ms.ToArray())
    } finally {
      $ms.Dispose()
      $g.Dispose()
      $bmp.Dispose()
    }
  }

  $fs = [System.IO.File]::Open($IcoPath, [System.IO.FileMode]::Create)
  $bw = New-Object System.IO.BinaryWriter($fs)
  try {
    $bw.Write([uint16]0)
    $bw.Write([uint16]1)
    $bw.Write([uint16]$sizes.Count)

    $offset = 6 + (16 * $sizes.Count)
    for ($i = 0; $i -lt $sizes.Count; $i++) {
      $sz = $sizes[$i]
      $data = $pngFrames[$i]
      $dimByte = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
      $bw.Write($dimByte)
      $bw.Write($dimByte)
      $bw.Write([byte]0)
      $bw.Write([byte]0)
      $bw.Write([uint16]1)
      $bw.Write([uint16]32)
      $bw.Write([uint32]$data.Length)
      $bw.Write([uint32]$offset)
      $offset += $data.Length
    }

    foreach ($data in $pngFrames) {
      $bw.Write($data)
    }
  } finally {
    $bw.Dispose()
    $fs.Dispose()
  }
} finally {
  $src.Dispose()
}

$VenvPython = Join-Path $RootDir "server\.venv\Scripts\python.exe"
if (-not (Test-Path $VenvPython)) {
  throw "Ambiente virtuale Python non trovato in server\.venv. Esegui prima: python -m venv server/.venv; server\.venv\Scripts\python.exe -m pip install -r server/requirements.txt"
}

Write-Host "[3/5] Verifica PyInstaller in server/.venv..." -ForegroundColor Cyan
& $VenvPython -m pip show pyinstaller *> $null
if ($LASTEXITCODE -ne 0) {
  & $VenvPython -m pip install -r (Join-Path $PSScriptRoot "requirements-build.txt")
  if ($LASTEXITCODE -ne 0) {
    throw "Installazione di PyInstaller fallita."
  }
}

Write-Host "[4/5] Compilazione eseguibile standalone CC-Events.exe (PyInstaller)..." -ForegroundColor Cyan
& $VenvPython -m PyInstaller --clean --noconfirm `
  --distpath (Join-Path $PSScriptRoot "dist") `
  --workpath (Join-Path $PSScriptRoot "build") `
  (Join-Path $PSScriptRoot "CC-Events.spec")
if ($LASTEXITCODE -ne 0) {
  throw "Compilazione PyInstaller fallita."
}

Remove-Item -Recurse -Force (Join-Path $PSScriptRoot "build") -ErrorAction SilentlyContinue

Write-Host "[5/5] Compilazione installer Windows (Inno Setup)..." -ForegroundColor Cyan
$IsccCmd = Get-Command iscc -ErrorAction SilentlyContinue
$IsccPath = if ($IsccCmd) { $IsccCmd.Source } else { $null }
if (-not $IsccPath) {
  $candidates = @(
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "${env:ProgramFiles}\Inno Setup 6\ISCC.exe",
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
  )
  $IsccPath = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
}

if ($IsccPath) {
  & $IsccPath (Join-Path $PSScriptRoot "CC-Events.iss")
  if ($LASTEXITCODE -ne 0) {
    throw "Compilazione Inno Setup fallita."
  }
  $SetupExe = Join-Path $PSScriptRoot "output\CC-Events-Setup.exe"
  Write-Host "`nCOMPLETATO! Installer creato in: $SetupExe" -ForegroundColor Green
} else {
  $AppExe = Join-Path $PSScriptRoot "dist\CC-Events\CC-Events.exe"
  Write-Warning "Inno Setup 6 (ISCC.exe) non trovato. L'eseguibile standalone è comunque pronto in: $AppExe"
  Write-Host "Per generare CC-Events-Setup.exe installa Inno Setup 6 (es. winget install JRSoftware.InnoSetup) e riesegui questo script." -ForegroundColor Yellow
}
