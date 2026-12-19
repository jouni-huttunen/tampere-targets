# Prints the brightness profile across a band of a photo, to find edges to the pixel: -Axis y walks
# down rows (averaging the columns X..X+W), -Axis x walks across columns (averaging rows Y..Y+H).
# Each line is "position brightness step", the step being the change from the previous position;
# the biggest steps are the edges. -Min hides lines whose step is smaller.
# Example (the top of the duct boxing in P14, down the column band 880-920):
#   powershell -File rauma/tools/profile.ps1 -In rauma/photos/P14-sink-wall-top-from-fridge.jpg -Axis y -X 880 -Y 690 -W 40 -H 170
param([string]$In, [ValidateSet('x', 'y')][string]$Axis, [int]$X, [int]$Y, [int]$W, [int]$H, [double]$Min = 0)
Add-Type -AssemblyName System.Drawing
$In = (Resolve-Path $In).Path
$bmp = New-Object System.Drawing.Bitmap $In
$prev = $null
$n = if ($Axis -eq 'y') { $H } else { $W }
for ($i = 0; $i -lt $n; $i++) {
  $sum = 0; $count = 0
  if ($Axis -eq 'y') { for ($c = $X; $c -lt $X + $W; $c++) { $p = $bmp.GetPixel($c, $Y + $i); $sum += 0.299 * $p.R + 0.587 * $p.G + 0.114 * $p.B; $count++ } }
  else { for ($r = $Y; $r -lt $Y + $H; $r++) { $p = $bmp.GetPixel($X + $i, $r); $sum += 0.299 * $p.R + 0.587 * $p.G + 0.114 * $p.B; $count++ } }
  $v = $sum / $count
  $step = if ($null -eq $prev) { 0 } else { $v - $prev }
  if ([math]::Abs($step) -ge $Min) { '{0} {1:N1} {2:+0.0;-0.0}' -f $(if ($Axis -eq 'y') { $Y + $i } else { $X + $i }), $v, $step }
  $prev = $v
}
$bmp.Dispose()
