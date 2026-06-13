# Генерация OG-картинки (1200x630) для ссылочных превью (og:image / twitter:image).
# Запуск:  powershell -ExecutionPolicy Bypass -File scripts\gen-og.ps1
# Результат: public/og.png — на неё ссылается <meta property="og:image"> в index.html.
# Меняешь брендинг/текст — поправь строки ниже и перезапусти.
Add-Type -AssemblyName System.Drawing
$W = 1200; $H = 630
$out = Join-Path $PSScriptRoot '..\public\og.png'
$bmp = New-Object System.Drawing.Bitmap($W, $H)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.Clear([System.Drawing.Color]::FromArgb(255, 7, 8, 13))

# Неоновые "блобы" как на живом фоне сайта
function Glow($cx, $cy, $r, $col) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddEllipse(($cx - $r), ($cy - $r), ($r * 2), ($r * 2))
  $pgb = New-Object System.Drawing.Drawing2D.PathGradientBrush($path)
  $pgb.CenterColor = $col
  $pgb.SurroundColors = @([System.Drawing.Color]::FromArgb(0, $col.R, $col.G, $col.B))
  $g.FillEllipse($pgb, ($cx - $r), ($cy - $r), ($r * 2), ($r * 2))
  $pgb.Dispose(); $path.Dispose()
}
Glow 250 200 580 ([System.Drawing.Color]::FromArgb(175, 70, 120, 255))
Glow 1010 560 620 ([System.Drawing.Color]::FromArgb(150, 255, 90, 205))
Glow 780 80 400 ([System.Drawing.Color]::FromArgb(120, 60, 225, 205))

# Лёгкое затемнение к низу для контраста текста
$vg = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Point(0, 0)), (New-Object System.Drawing.Point(0, $H)), ([System.Drawing.Color]::FromArgb(40, 0, 0, 4)), ([System.Drawing.Color]::FromArgb(165, 0, 0, 4)))
$g.FillRectangle($vg, 0, 0, $W, $H); $vg.Dispose()

$white = [System.Drawing.Color]::FromArgb(255, 245, 247, 255)
$accent = [System.Drawing.Color]::FromArgb(255, 120, 200, 255)
$muted = [System.Drawing.Color]::FromArgb(255, 170, 180, 200)
$bW = New-Object System.Drawing.SolidBrush($white)
$bA = New-Object System.Drawing.SolidBrush($accent)
$bM = New-Object System.Drawing.SolidBrush($muted)

$fBig = New-Object System.Drawing.Font('Arial Black', 112, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$x = 82; $y = 190
$s1 = "FORZA "
$sz1 = $g.MeasureString($s1, $fBig)
$g.DrawString($s1, $fBig, $bW, $x, $y)
$g.DrawString("RADIO", $fBig, $bA, ($x + $sz1.Width - 34), $y)

$fTag = New-Object System.Drawing.Font('Segoe UI', 31, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$g.DrawString("Synced Forza Horizon online radio  -  Horizon 5 & 6", $fTag, $bM, 90, 348)

$fSmall = New-Object System.Drawing.Font('Segoe UI', 23, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$g.FillEllipse((New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 70, 90))), 92, 432, 15, 15)
$g.DrawString("LIVE  -  12 STATIONS  -  FREE & NON-COMMERCIAL", $fSmall, $bW, 118, 428)

$fDom = New-Object System.Drawing.Font('Segoe UI Semibold', 27, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$dz = $g.MeasureString("forzaradio.com", $fDom)
$g.DrawString("forzaradio.com", $fDom, $bA, ($W - $dz.Width - 66), ($H - 66))

$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
"OK -> $out"
