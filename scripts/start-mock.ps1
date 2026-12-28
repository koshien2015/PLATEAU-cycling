# 模擬センサーで起動する。-Lan を付けると、家庭内 LAN の iPad から開ける。終了は Ctrl+C。
param(
    [switch]$Lan,
    [int]$Port = 8000
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lan-common.ps1')
$gateway = Join-Path (Split-Path $PSScriptRoot -Parent) 'services\gateway'

$options = @('--source', 'mock', '--port', $Port)
if ($Lan) {
    $all = @(Get-LanCandidate)
    $all | Format-Table IPAddress, Interface, Category -AutoSize | Out-String | Write-Host
    $private = @($all | Where-Object { $_.Category -eq 'Private' })
    if ($private.Count -eq 0) {
        Write-Host '「プライベート」に設定されたネットワークがないため、LAN では起動しません。' -ForegroundColor Red
        Write-Host '信頼できる自宅の Wi-Fi なら、Windows の「設定 → ネットワークとインターネット → 接続中のネットワーク」で「プライベート ネットワーク」を選んでください。'
        Write-Host '公開 Wi-Fi では使わないでください。'
        exit 1
    }
    $options += @('--lan', $private[0].IPAddress)
    Write-Host '下の URL を、同じ Wi-Fi につないだ iPad の Safari で開いてください。'
    Write-Host 'Windows Firewall の確認が出たら、「プライベート ネットワーク」だけを許可するか判断してください。'
}
& uv run --no-sync --directory $gateway python -m gateway.server @options
exit $LASTEXITCODE
