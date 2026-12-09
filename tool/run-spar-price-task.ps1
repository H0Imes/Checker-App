param(
    [switch]$Install,
    [string]$GitHubPath
)

$ErrorActionPreference = 'Stop'
$taskName = 'Checker App SPAR Price Refresh'

if ($Install) {
    $existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($existing.State -eq 'Running') {
        throw 'The daily price task is running. Install updates after it finishes.'
    }
    $state = Join-Path (Split-Path -Parent $PSScriptRoot) '.spar-refresh'
    New-Item -ItemType Directory -Force -Path $state | Out-Null
    $node = (Get-Command node.exe -CommandType Application).Source
    $github = (Get-Command gh.exe -CommandType Application).Source
    & $github auth status --hostname github.com
    if ($LASTEXITCODE -ne 0) { throw 'GitHub CLI authentication is required.' }

    Copy-Item -LiteralPath $node -Destination (Join-Path $state 'node.exe')
    foreach ($file in @('run-spar-price-task.ps1', 'publish-spar-prices.mjs', 'refresh-spar-prices.mjs')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $state
    }
    $script = Join-Path $state 'run-spar-price-task.ps1'
    $action = New-ScheduledTaskAction -Execute (Join-Path $PSHOME 'powershell.exe') `
        -Argument "-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File `"$script`" -GitHubPath `"$github`"" `
        -WorkingDirectory $state
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $triggers = @(
        (New-ScheduledTaskTrigger -Daily -At '07:15')
        (New-ScheduledTaskTrigger -AtLogOn -User $user)
    )
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
        -RunOnlyIfNetworkAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 30) `
        -ExecutionTimeLimit (New-TimeSpan -Hours 4)
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $triggers `
        -Settings $settings -Principal $principal -Force | Out-Null
    Write-Output "Installed $taskName. Log: $(Join-Path $state 'last-run.log')"
    return
}

$env:CHECKER_GH_PATH = $GitHubPath
$node = Join-Path $PSScriptRoot 'node.exe'
$publisher = Join-Path $PSScriptRoot 'publish-spar-prices.mjs'
$log = Join-Path $PSScriptRoot 'last-run.log'
"Started $(Get-Date -Format o)" | Set-Content -LiteralPath $log -Encoding Unicode
# The catalog scan can outlast the PC's idle timeout. Hold the request while it runs.
Add-Type -Name RefreshPower -Namespace Checker -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("kernel32.dll")]
public static extern uint SetThreadExecutionState(uint flags);
'@
$continuous = [uint32]2147483648
$systemRequired = [uint32]1
$awake = [Checker.RefreshPower]::SetThreadExecutionState($continuous -bor $systemRequired)
try {
    # Capture native stderr in the log while preserving the node process exit code.
    $ErrorActionPreference = 'Continue'
    & $node $publisher *>> $log
    $status = $LASTEXITCODE
} finally {
    if ($awake) { [void][Checker.RefreshPower]::SetThreadExecutionState($continuous) }
}
"Finished $(Get-Date -Format o) with exit $status" | Add-Content -LiteralPath $log -Encoding Unicode
exit $status
