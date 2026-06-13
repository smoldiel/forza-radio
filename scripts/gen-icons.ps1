# Генерация PWA-иконок (PNG) из брендового «broadcast»-знака (дуги + точка).
# Запуск: powershell -ExecutionPolicy Bypass -File scripts\gen-icons.ps1
# Результат: public/icons/icon-192.png, icon-512.png, icon-180.png, icon-maskable-512.png
Add-Type -AssemblyName System.Drawing
$dir = Join-Path $PSScriptRoot '..\public\icons'
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }

function RoundedPath($x, $y, $w, $h, $r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  if ($r -le 0) { $p.AddRectangle((New-Object System.Drawing.RectangleF($x, $y, $w, $h))); return $p }
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc(($x + $w - $d), $y, $d, $d, 270, 90)
  $p.AddArc(($x + $w - $d), ($y + $h - $d), $d, $d, 0, 90)
  $p.AddArc($x, ($y + $h - $d), $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

function MakeIcon($size, $corner, $frac, $out) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $tile = RoundedPath 0 0 $size $size ($size * $corner)
  $g.SetClip($tile)
  $g.Clear([System.Drawing.Color]::FromArgb(255, 11, 13, 20))
  # неоновое свечение в углу
  $gr = $size * 0.9
  $glow = New-Object System.Drawing.Drawing2D.GraphicsPath
  $glow.AddEllipse(($size * 0.05 - $gr), ($size * 0.02 - $gr), ($gr * 2), ($gr * 2))
  $pgb = New-Object System.Drawing.Drawing2D.PathGradientBrush($glow)
  $pgb.CenterColor = [System.Drawing.Color]::FromArgb(150, 60, 120, 255)
  $pgb.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 60, 120, 255))
  $g.FillRectangle($pgb, 0, 0, $size, $size)
  $pgb.Dispose(); $glow.Dispose()
  # эмблема: парные дуги "(" и ")" + центральная точка
  $cx = $size / 2; $cy = $size / 2
  $R = $size * $frac / 2
  $ro = $R; $ri = $R * 0.58; $rd = $R * 0.17; $pw = [float]($R * 0.18)
  $accent = [System.Drawing.Color]::FromArgb(255, 126, 200, 255)
  $accentDim = [System.Drawing.Color]::FromArgb(205, 74, 155, 224)
  $penIn = New-Object System.Drawing.Pen($accent, $pw); $penIn.StartCap = 'Round'; $penIn.EndCap = 'Round'
  $penOut = New-Object System.Drawing.Pen($accentDim, $pw); $penOut.StartCap = 'Round'; $penOut.EndCap = 'Round'
  $g.DrawArc($penOut, ($cx - $ro), ($cy - $ro), ($ro * 2), ($ro * 2), -52, 104)
  $g.DrawArc($penIn, ($cx - $ri), ($cy - $ri), ($ri * 2), ($ri * 2), -52, 104)
  $g.DrawArc($penOut, ($cx - $ro), ($cy - $ro), ($ro * 2), ($ro * 2), 128, 104)
  $g.DrawArc($penIn, ($cx - $ri), ($cy - $ri), ($ri * 2), ($ri * 2), 128, 104)
  $dot = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 235, 245, 255))
  $g.FillEllipse($dot, ($cx - $rd), ($cy - $rd), ($rd * 2), ($rd * 2))
  $g.ResetClip()
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $penIn.Dispose(); $penOut.Dispose(); $dot.Dispose(); $tile.Dispose(); $g.Dispose(); $bmp.Dispose()
}

# any-иконки: скруглённая плитка, эмблема крупнее
MakeIcon 192 0.22 0.62 (Join-Path $dir 'icon-192.png')
MakeIcon 512 0.22 0.62 (Join-Path $dir 'icon-512.png')
MakeIcon 180 0.22 0.62 (Join-Path $dir 'icon-180.png')
# maskable: во весь квадрат (ОС сама обрежет), эмблема в безопасной зоне ~50%
MakeIcon 512 0.0 0.50 (Join-Path $dir 'icon-maskable-512.png')
"icons done -> $dir"
