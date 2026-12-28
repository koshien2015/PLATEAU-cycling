# 模擬センサーで起動する。-Lan を付けると、家庭内 LAN の iPad から開ける。終了は Ctrl+C。
param(
    [switch]$Lan,
    [int]$Port = 8000
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lan-common.ps1')
Start-Gateway -Source mock -Lan:$Lan -Port $Port
