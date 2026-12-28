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
