import subprocess, sys
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

ps_script = r"""
$desk = [Environment]::GetFolderPath('Desktop')
$dir = 'D:\VibeCoding\Claude\高项备考打卡网站'
$lnk = Join-Path $desk '高项每日打卡.lnk'
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($lnk)
$sc.TargetPath = Join-Path $dir 'index.html'
$sc.WorkingDirectory = $dir
$sc.Description = '高项备考每日计划与打卡网站'
$iconCandidates = @(
  (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
  (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
  (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
  (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
  (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
)
foreach ($ic in $iconCandidates) { if (Test-Path $ic) { $sc.IconLocation = ($ic + ',0'); break } }
$sc.Save()
$check = $ws.CreateShortcut($lnk)
[PSCustomObject]@{ Desktop=$desk; Exists=(Test-Path $lnk); Target=$check.TargetPath; Icon=$check.IconLocation } | ConvertTo-Json -Compress
"""

r = subprocess.run(['powershell.exe', '-NoProfile', '-Command', ps_script], capture_output=True)
print(r.stdout.decode('utf-8', errors='replace').strip())
if r.returncode != 0:
    print('stderr:', r.stderr.decode('utf-8', errors='replace')[:500])
