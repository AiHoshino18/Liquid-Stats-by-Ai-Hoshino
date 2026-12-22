# Liquid Stats for Windows: reads what plays from Windows' own media sessions (the same list as the volume flyout:
# Spotify, Apple Music, browsers, Liquid Dark for Windows, any player) and prints one JSON line per change.
# Built into Windows 10 / 11: nothing to install. Started by the app (main.cjs); stops when the app closes.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); [void]$task.Wait(5000); $task.Result }
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$M = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$Props = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$mgr = Await ($M::RequestAsync()) $M
$last = @{}
$epoch = [DateTimeOffset]::FromUnixTimeMilliseconds(0)
while ($true) {
  $seen = @{}
  try {
    foreach ($s in $mgr.GetSessions()) {
      $id = [string]$s.SourceAppUserModelId; if (-not $id) { continue }
      $seen[$id] = 1
      try {
        $p = Await ($s.TryGetMediaPropertiesAsync()) $Props
        $pb = $s.GetPlaybackInfo(); $tl = $s.GetTimelineProperties()
        $o = [ordered]@{
          id = $id; title = [string]$p.Title; artist = [string]$p.Artist; album = [string]$p.AlbumTitle; albumArtist = [string]$p.AlbumArtist
          kind = [string]$p.PlaybackType; dur = [long]($tl.EndTime - $tl.StartTime).TotalMilliseconds
          status = [int]$pb.PlaybackStatus; rate = $(if ($pb.PlaybackRate) { [double]$pb.PlaybackRate } else { 1.0 })
          pos = [long]$tl.Position.TotalMilliseconds; at = [long]($tl.LastUpdatedTime - $epoch).TotalMilliseconds
        }
        $line = $o | ConvertTo-Json -Compress
        $sig = "$($o.title)|$($o.artist)|$($o.album)|$($o.dur)|$($o.status)|$($o.pos)|$($o.at)|$($o.rate)"
        if ($last[$id] -ne $sig) { $last[$id] = $sig; [Console]::Out.WriteLine($line); [Console]::Out.Flush() }
      } catch { }
    }
  } catch { }
  foreach ($k in @($last.Keys)) { if (-not $seen.ContainsKey($k)) { $last.Remove($k); [Console]::Out.WriteLine((@{ id = $k; gone = 1 } | ConvertTo-Json -Compress)); [Console]::Out.Flush() } }
  Start-Sleep -Milliseconds 1000
}
