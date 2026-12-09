# Checker-App

## SPAR and INTERSPAR prices

The Windows publisher refreshes `release/spar-prices.json` from SPAR Produktwelt
at 07:15 local time. It checks that both stores have current prices and verifies
the committed feed on GitHub. Run it on a machine that can reach Produktwelt
and stays signed in to Windows. Task Scheduler catches up when the machine
becomes available.

Install or update the task from a checkout with Node and an authenticated
GitHub CLI that can write to this repository.

```powershell
powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\tool\run-spar-price-task.ps1 -Install
```

The task is named **Checker App SPAR Price Refresh**. Its latest run log is
`.spar-refresh/last-run.log`. GitHub Actions also attempts the refresh and
records a warning in the run summary if Produktwelt denies access.
