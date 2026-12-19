# Several zoomed tiles of one photo on one sheet, each with a 5 px grid labelled every 20 px.
# Specs: "name:x,y,w,h;name:x,y,w,h;..." Example (table corners in P5):
#   powershell -File rauma/tools/montage.ps1 -In rauma/photos/P05-table-with-can.jpg -Scale 4 -Cols 4 -Out corners.png -Specs "farL:740,450,90,90;farR:1430,440,90,90;nearL:540,1220,90,90;nearR:1860,1220,90,90"
param([string]$In, [string]$Specs, [double]$Scale = 5, [int]$Cols = 4, [string]$Out)
# Specs: "name:x,y,w,h;name:x,y,w,h;..." Each tile is enlarged with a 5 px grid labelled every 10 px.
Add-Type -AssemblyName System.Drawing
# System.Drawing resolves relative paths against the process folder, not PowerShell's.
$In = (Resolve-Path $In).Path
$Out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Out)
$src = [System.Drawing.Image]::FromFile($In)
$tiles = $Specs.Split(';') | Where-Object { $_ } | ForEach-Object {
  $n, $r = $_.Split(':'); $v = $r.Split(',') | ForEach-Object { [int]$_ }
  [pscustomobject]@{ Name = $n; X = $v[0]; Y = $v[1]; W = $v[2]; H = $v[3] }
}
$tw = [int](($tiles | Measure-Object -Property W -Maximum).Maximum * $Scale)
$th = [int](($tiles | Measure-Object -Property H -Maximum).Maximum * $Scale) + 16
$rows = [math]::Ceiling($tiles.Count / $Cols)
$bmp = New-Object System.Drawing.Bitmap ($tw * $Cols + 4 * $Cols), ($th * $rows + 4 * $rows)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::Black)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
$thin = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(70, 255, 0, 255)), 1
$thick = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(170, 255, 0, 0)), 1
$font = New-Object System.Drawing.Font 'Consolas', 8
$bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(190, 255, 255, 255))
$i = 0
foreach ($t in $tiles) {
  $ox = ($i % $Cols) * ($tw + 4); $oy = [math]::Floor($i / $Cols) * ($th + 4) + 16
  $g.DrawString($t.Name, (New-Object System.Drawing.Font 'Consolas', 10), [System.Drawing.Brushes]::Yellow, $ox, $oy - 16)
  $dst = New-Object System.Drawing.Rectangle $ox, $oy, ([int]($t.W * $Scale)), ([int]($t.H * $Scale))
  $g.DrawImage($src, $dst, (New-Object System.Drawing.Rectangle $t.X, $t.Y, $t.W, $t.H), [System.Drawing.GraphicsUnit]::Pixel)
  for ($gx = [math]::Ceiling($t.X / 5) * 5; $gx -le $t.X + $t.W; $gx += 5) {
    $px = $ox + ($gx - $t.X) * $Scale; $pen = if ($gx % 10 -eq 0) { $thick } else { $thin }
    $g.DrawLine($pen, $px, $oy, $px, $oy + $t.H * $Scale)
    if ($gx % 20 -eq 0) { $g.FillRectangle($bg, $px + 1, $oy, 28, 11); $g.DrawString("$gx", $font, [System.Drawing.Brushes]::Red, $px + 1, $oy) }
  }
  for ($gy = [math]::Ceiling($t.Y / 5) * 5; $gy -le $t.Y + $t.H; $gy += 5) {
    $py = $oy + ($gy - $t.Y) * $Scale; $pen = if ($gy % 10 -eq 0) { $thick } else { $thin }
    $g.DrawLine($pen, $ox, $py, $ox + $t.W * $Scale, $py)
    if ($gy % 20 -eq 0) { $g.FillRectangle($bg, $ox, $py + 1, 28, 11); $g.DrawString("$gy", $font, [System.Drawing.Brushes]::Red, $ox, $py + 1) }
  }
  $i++
}
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
"tiles=$($tiles.Count) -> $Out"
$g.Dispose(); $bmp.Dispose(); $src.Dispose()
