param([string]$OutDir = $PSScriptRoot)
Add-Type -AssemblyName System.Drawing
function C($a,$r,$g,$b) { [System.Drawing.Color]::FromArgb($a,$r,$g,$b) }
function Draw-Icon([int]$S) {
  $bmp = New-Object System.Drawing.Bitmap $S, $S
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::Transparent)
  $f = $S / 256.0
  # fundo azul-marinho arredondado (igual ao ícone anterior)
  $r = 56 * $f; $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $p.AddArc(0,0,$r,$r,180,90); $p.AddArc($S-$r,0,$r,$r,270,90); $p.AddArc($S-$r,$S-$r,$r,$r,0,90); $p.AddArc(0,$S-$r,$r,$r,90,90); $p.CloseFigure()
  $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Point 0,0), (New-Object System.Drawing.Point 0,$S), (C 255 36 52 105), (C 255 12 17 38)
  $g.FillPath($bg, $p)

  # ---- canudo inclinado (desenhado na horizontal e girado) ----
  $state = $g.Save()
  $g.TranslateTransform([float](122*$f), [float](140*$f))
  $g.RotateTransform(-32)
  $L = 92; $H = 30   # meio comprimento, meia altura
  $paper = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.PointF 0, ([float](-$H*$f))), (New-Object System.Drawing.PointF 0, ([float]($H*$f))), (C 255 255 244 214), (C 255 214 178 112)
  $g.FillRectangle($paper, [float](-$L*$f), [float](-$H*$f), [float](2*$L*$f), [float](2*$H*$f))
  # ponta esquerda (borda arredondada do papel)
  $g.FillEllipse($paper, [float](($L* -1 - 12)*$f), [float](-$H*$f), [float](24*$f), [float](2*$H*$f))
  # ponta direita: o rolo visto de frente (espiral)
  $edge = New-Object System.Drawing.SolidBrush (C 255 236 206 146)
  $g.FillEllipse($edge, [float](($L-14)*$f), [float](-$H*$f), [float](28*$f), [float](2*$H*$f))
  $sp = New-Object System.Drawing.Pen (C 255 170 128 60), ([float]([Math]::Max(1, 3*$f)))
  $g.DrawEllipse($sp, [float](($L-8)*$f), [float](-18*$f), [float](16*$f), [float](36*$f))
  $g.DrawEllipse($sp, [float](($L-3)*$f), [float](-8*$f), [float](6*$f), [float](16*$f))
  # fita vermelha no meio
  $red = New-Object System.Drawing.SolidBrush (C 255 196 30 48)
  $redDark = New-Object System.Drawing.SolidBrush (C 255 140 16 32)
  $g.FillRectangle($red, [float](-10*$f), [float](-($H+1)*$f), [float](20*$f), [float](2*($H+1)*$f))
  # pontas da fita caindo
  $P = { param($x,$y) New-Object System.Drawing.PointF ([float]($x*$f)), ([float]($y*$f)) }
  $g.FillPolygon($redDark, @((& $P -6 ($H-2)), (& $P 4 ($H-2)), (& $P -10 ($H+40)), (& $P -18 ($H+32))))
  $g.FillPolygon($red, @((& $P 0 ($H-2)), (& $P 10 ($H-2)), (& $P 22 ($H+34)), (& $P 12 ($H+40))))
  # laço
  $g.FillEllipse($red, [float](-22*$f), [float](-($H+14)*$f), [float](22*$f), [float](18*$f))
  $g.FillEllipse($red, [float](0*$f), [float](-($H+14)*$f), [float](22*$f), [float](18*$f))
  $g.FillEllipse($redDark, [float](-7*$f), [float](-($H+9)*$f), [float](14*$f), [float](12*$f))
  $g.Restore($state)

  # ---- nota musical dourada saindo pela ponta de cima ----
  $gold = New-Object System.Drawing.SolidBrush (C 255 242 181 68)
  $pg = New-Object System.Drawing.Pen (C 255 242 181 68), ([float](8*$f))
  $g.FillEllipse($gold, [float](178*$f), [float](58*$f), [float](30*$f), [float](22*$f))
  $g.DrawLine($pg, (& $P 205 68), (& $P 205 18))
  $g.DrawLine($pg, (& $P 203 20), (& $P 230 32))
  $g.Dispose(); return $bmp
}
$sizes = 256,48,32,16
$pngs = foreach ($s in $sizes) { $b = Draw-Icon $s; $ms = New-Object System.IO.MemoryStream; $b.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose(); ,$ms.ToArray() }
$out = New-Object System.IO.MemoryStream; $w = New-Object System.IO.BinaryWriter $out
$w.Write([UInt16]0); $w.Write([UInt16]1); $w.Write([UInt16]$sizes.Count)
$off = 6 + 16 * $sizes.Count
for ($i=0; $i -lt $sizes.Count; $i++) { $s=$sizes[$i]; $w.Write([byte]($s % 256)); $w.Write([byte]($s % 256)); $w.Write([byte]0); $w.Write([byte]0); $w.Write([UInt16]1); $w.Write([UInt16]32); $w.Write([UInt32]$pngs[$i].Length); $w.Write([UInt32]$off); $off += $pngs[$i].Length }
foreach ($d in $pngs) { $w.Write($d) }
[System.IO.File]::WriteAllBytes("$OutDir\icone.ico", $out.ToArray())
$b = Draw-Icon 256; $b.Save("$OutDir\icone-preview.png"); $b.Dispose()
"ok"
