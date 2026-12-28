# LAN 関連の共通関数。設定の変更は行わない。

function Get-LanCandidate {
    # 家庭内 LAN のアドレスだけを返す（WSL や Docker の仮想アダプターは除く）
    Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred |
        Where-Object { $_.IPAddress -match '^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Docker|VirtualBox|VMware' } |
        ForEach-Object {
            $network = Get-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -ErrorAction SilentlyContinue
            [pscustomobject]@{
                IPAddress = $_.IPAddress
                Interface = $_.InterfaceAlias
                Category  = if ($network) { [string]$network.NetworkCategory } else { '不明' }
            }
        }
}

function Start-Gateway {
    # サーバーを起動する。終了は Ctrl+C
    param([string]$Source, [switch]$Lan, [int]$Port)
    $gateway = Join-Path (Split-Path $PSScriptRoot -Parent) 'services\gateway'

    $options = @('--source', $Source, '--port', $Port)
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
}
