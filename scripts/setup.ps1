# 初回と更新後に実行する。必要なソフトの確認、依存のインストール、画面のビルドを行う。
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent

$missing = $false
foreach ($tool in @(
        @{ Name = 'node'; Hint = 'https://nodejs.org/ から Node.js 22 LTS を入れてください' },
        @{ Name = 'pnpm'; Hint = 'PowerShell で「corepack enable pnpm」を実行してください' },
        @{ Name = 'uv'; Hint = 'https://docs.astral.sh/uv/ の手順で入れてください' })) {
    $command = Get-Command $tool.Name -ErrorAction SilentlyContinue
    if ($command) {
        Write-Host ("{0}: {1}" -f $tool.Name, (& $tool.Name --version | Select-Object -First 1))
    } else {
        Write-Host ("{0} が見つかりません。{1}" -f $tool.Name, $tool.Hint) -ForegroundColor Red
        $missing = $true
    }
}
if ($missing) { exit 1 }

function Invoke-Step([string]$Title, [scriptblock]$Command) {
    Write-Host "`n== $Title"
    & $Command
    if ($LASTEXITCODE -ne 0) {
        Write-Host "失敗しました: $Title" -ForegroundColor Red
        exit 1
    }
}

Push-Location $root
try {
    # Windows の証明書を使う（ウイルス対策ソフトなどが通信を検査する環境でも取得できるように）
    Invoke-Step 'gateway の依存' { uv sync --directory services/gateway --system-certs }
    Invoke-Step '画面の依存' { pnpm install --frozen-lockfile }
    Invoke-Step '画面のビルド' { pnpm --filter web build }
} finally {
    Pop-Location
}
Write-Host "`n準備ができました。次は scripts\start-mock.ps1 を実行してください。"
