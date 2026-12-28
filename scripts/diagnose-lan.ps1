# iPad からつながらないときの確認。表示だけを行い、設定は変更しない。
param([int]$Port = 8000)
. (Join-Path $PSScriptRoot 'lan-common.ps1')

Write-Host '== この PC の LAN アドレス'
$all = @(Get-LanCandidate)
if ($all.Count -eq 0) { Write-Host '見つかりません。Wi-Fi か LAN ケーブルの接続を確認してください。' }
$all | Format-Table IPAddress, Interface, Category -AutoSize | Out-String | Write-Host

Write-Host "== ポート $Port"
$listeners = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
if ($listeners.Count -eq 0) {
    Write-Host '待ち受けているプログラムがありません。先に scripts\start-ride.ps1 -Lan（模擬なら start-mock.ps1 -Lan）を実行してください。'
}
foreach ($l in $listeners) {
    $process = Get-Process -Id $l.OwningProcess -ErrorAction SilentlyContinue
    Write-Host ("{0} で {1} が待ち受けています。" -f $l.LocalAddress, $process.ProcessName)
    if ($l.LocalAddress -eq '127.0.0.1') { Write-Host 'PC 専用の状態です。iPad から開くには -Lan を付けて起動してください。' }
    try {
        $health = Invoke-RestMethod -Uri ("http://{0}:{1}/health" -f $l.LocalAddress, $Port) -TimeoutSec 3
        Write-Host ("応答: {0}（モード: {1}）" -f $health.status, $health.mode)
    } catch {
        Write-Host '応答がありません。別のプログラムがこのポートを使っている可能性があります。-Port 8010 などで試してください。'
    }
}

Write-Host "`n== Windows Firewall（python に関する受信規則）"
$rules = @(Get-NetFirewallRule -Direction Inbound -Enabled True -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -match 'python' })
if ($rules.Count -eq 0) { Write-Host '該当する規則はありません。' }
$rules | Format-Table DisplayName, Action, Profile -AutoSize | Out-String | Write-Host
Write-Host 'Action が Block の規則があると、iPad からつながりません。'

$private = @($all | Where-Object { $_.Category -eq 'Private' })
if ($private.Count -gt 0) {
    Write-Host "`n== 許可が必要な場合（このスクリプトは実行しません）"
    Write-Host '内容を理解したうえで、管理者の PowerShell で自分で実行してください。家庭内の機器だけに許可します。'
    Write-Host "  New-NetFirewallRule -DisplayName 'plateau-cycling' -Direction Inbound -Protocol TCP -LocalPort $Port -Profile Private -RemoteAddress LocalSubnet -Action Allow"
    Write-Host '不要になったら:'
    Write-Host "  Remove-NetFirewallRule -DisplayName 'plateau-cycling'"
}
