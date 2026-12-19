# Crops a region of a photo, enlarges it and draws a pixel grid labelled in the photo's own
# coordinates, so edges can be read to a fraction of a pixel for rauma/measurements.json.
# Example (the can in P12):
#   powershell -File rauma/tools/crop.ps1 -In rauma/photos/P12-doorway-1x-with-can.jpg -X 830 -Y 1040 -W 90 -H 110 -Scale 7 -Grid 5 -Out can.png
param(
  [string]$In, [int]$X, [int]$Y, [int]$W, [int]$H, [double]$Scale = 3, [int]$Grid = 10, [string]$Out, [switch]$LabelAll
)
Add-Type -AssemblyName System.Drawing
# System.Drawing resolves relative paths against the process folder, not PowerShell's.
$In = (Resolve-Path $In).Path
$Out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Out)
$src = [System.Drawing.Image]::FromFile($In)
$ow = [int]($W * $Scale); $oh = [int]($H * $Scale)
$bmp = New-Object System.Drawing.Bitmap $ow, $oh
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
$g.DrawImage($src, (New-Object System.Drawing.Rectangle 0, 0, $ow, $oh), (New-Object System.Drawing.Rectangle $X, $Y, $W, $H), [System.Drawing.GraphicsUnit]::Pixel)
$thin = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(90, 255, 0, 255)), 1
$thick = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(200, 255, 0, 0)), 1
$font = New-Object System.Drawing.Font 'Consolas', 9
$brush = [System.Drawing.Brushes]::Red
$bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(180, 255, 255, 255))
$major = $Grid * 5
for ($gx = [math]::Ceiling($X / $Grid) * $Grid; $gx -le $X + $W; $gx += $Grid) {
  $px = ($gx - $X) * $Scale
  $pen = if ($gx % $major -eq 0) { $thick } else { $thin }
  $g.DrawLine($pen, $px, 0, $px, $oh)
  if ($LabelAll -or $gx % $major -eq 0) { $g.FillRectangle($bg, $px + 1, 0, 34, 13); $g.DrawString("$gx", $font, $brush, $px + 1, 0) }
}
for ($gy = [math]::Ceiling($Y / $Grid) * $Grid; $gy -le $Y + $H; $gy += $Grid) {
  $py = ($gy - $Y) * $Scale
  $pen = if ($gy % $major -eq 0) { $thick } else { $thin }
  $g.DrawLine($pen, 0, $py, $ow, $py)
  if ($LabelAll -or $gy % $major -eq 0) { $g.FillRectangle($bg, 0, $py + 1, 34, 13); $g.DrawString("$gy", $font, $brush, 0, $py + 1) }
}
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
"$($src.Width)x$($src.Height) -> $Out"
$g.Dispose(); $bmp.Dispose(); $src.Dispose()
