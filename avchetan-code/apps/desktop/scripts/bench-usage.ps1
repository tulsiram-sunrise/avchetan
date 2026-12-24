# Measures the installed Avchetan's CPU time and memory on Windows over hours, for a release
# (docs/conventions/releasing.md). Read-only: it never starts, stops or changes a process.
#
#   pnpm --filter @avchetan/desktop bench:usage -OutCsv C:\temp\usage.csv [-IntervalSec 300]
#   pnpm --filter @avchetan/desktop bench:usage -Summary C:\temp\usage.csv [-SkipMinutes 30]
#
# Recording writes one row per group every IntervalSec: the app (avchetan-desktop.exe), its
# WebView2 processes (any depth) and the hub (avchetan-hub.exe). The summary gives each group's
# average CPU as a share of one core, and its average and highest memory. Time while the PC
# slept (a gap over twice the interval) and a process restarting (its CPU total going down)
# are left out instead of counted.
param(
  [string]$OutCsv,
  [int]$IntervalSec = 300,
  [string]$Summary,
  [int]$SkipMinutes = 0
)

$Groups = 'desktop', 'webview', 'hub'

function Get-UsageRows {
  $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name
  $byParent = @{}
  foreach ($p in $all) {
    $key = [int]$p.ParentProcessId
    if (-not $byParent.ContainsKey($key)) { $byParent[$key] = @() }
    $byParent[$key] += $p
  }
  $groupOf = @{}
  foreach ($root in ($all | Where-Object { $_.Name -eq 'avchetan-desktop.exe' })) {
    $queue = New-Object System.Collections.Queue
    $queue.Enqueue($root)
    while ($queue.Count -gt 0) {
      $p = $queue.Dequeue()
      $groupOf[[int]$p.ProcessId] = switch ($p.Name) {
        'avchetan-desktop.exe' { 'desktop' }
        'avchetan-hub.exe' { 'hub' }
        default { 'webview' }
      }
      foreach ($c in $byParent[[int]$p.ProcessId]) { $queue.Enqueue($c) }
    }
  }
  foreach ($h in ($all | Where-Object { $_.Name -eq 'avchetan-hub.exe' })) {
    $groupOf[[int]$h.ProcessId] = 'hub'
  }

  $sums = @{}
  foreach ($g in $Groups) { $sums[$g] = @(0.0, 0.0, 0) }
  foreach ($procId in $groupOf.Keys) {
    $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
    if ($null -eq $proc) { continue } # it exited between the two queries
    $g = $groupOf[$procId]
    $sums[$g][0] += $proc.TotalProcessorTime.TotalSeconds
    $sums[$g][1] += $proc.PrivateMemorySize64 / 1MB
    $sums[$g][2] += 1
  }
  return $sums
}

function Write-UsageSummary([string]$path, [int]$skip) {
  $rows = Import-Csv -Path $path
  if ($rows.Count -eq 0) { throw "No rows in $path" }
  $start = [datetime]$rows[0].time
  $from = $start.AddMinutes($skip)
  $interval = $null
  $times = @($rows | ForEach-Object { [datetime]$_.time } | Sort-Object -Unique)
  if ($times.Count -ge 2) { $interval = ($times[1] - $times[0]).TotalSeconds }

  "{0}: {1} to {2}, first {3} min left out" -f (Split-Path $path -Leaf), $from, $times[-1], $skip
  foreach ($g in $Groups) {
    $mine = @($rows | Where-Object { $_.group -eq $g -and [datetime]$_.time -ge $from })
    $cpu = 0.0; $seconds = 0.0; $mem = @()
    for ($i = 0; $i -lt $mine.Count; $i++) {
      if ([int]$mine[$i].processes -gt 0) { $mem += [double]$mine[$i].private_mb }
      if ($i -eq 0) { continue }
      $gap = ([datetime]$mine[$i].time - [datetime]$mine[$i - 1].time).TotalSeconds
      $used = [double]$mine[$i].cpu_seconds_total - [double]$mine[$i - 1].cpu_seconds_total
      if ($null -ne $interval -and $gap -gt 2 * $interval) { continue } # the PC slept
      if ($used -lt 0) { continue } # a process restarted or exited
      $cpu += $used; $seconds += $gap
    }
    $share = if ($seconds -gt 0) { 100 * $cpu / $seconds } else { 0 }
    $avg = if ($mem.Count) { ($mem | Measure-Object -Average).Average } else { 0 }
    $max = if ($mem.Count) { ($mem | Measure-Object -Maximum).Maximum } else { 0 }
    "  {0,-8} CPU {1,5:F2}% of one core over {2,5:F1} h   memory avg {3,4:F0} MB, max {4,4:F0} MB" -f $g, $share, ($seconds / 3600), $avg, $max
  }
}

if ($Summary) {
  Write-UsageSummary $Summary $SkipMinutes
  exit 0
}
if (-not $OutCsv) { throw 'Give -OutCsv <file> to record, or -Summary <file> to read one.' }
if (-not (Test-Path $OutCsv)) {
  'time,group,processes,cpu_seconds_total,private_mb' | Out-File -FilePath $OutCsv -Encoding utf8
}
while ($true) {
  $now = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss')
  $sums = Get-UsageRows
  foreach ($g in $Groups) {
    $s = $sums[$g]
    ('{0},{1},{2},{3:F2},{4:F1}' -f $now, $g, $s[2], $s[0], $s[1]) |
      Out-File -FilePath $OutCsv -Append -Encoding utf8
  }
  Start-Sleep -Seconds $IntervalSec
}
