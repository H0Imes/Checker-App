# Checker-App

## SPAR and INTERSPAR prices

The daily workflow refreshes `release/spar-prices.json` from SPAR Produktwelt.
If Produktwelt denies access to GitHub Actions, the run summary records the
skipped refresh and the published feed keeps its original date.

To refresh the feed from a machine with access, run
`node tool/refresh-spar-prices.mjs` in a current checkout. After it succeeds,
commit and push `release/spar-prices.json`.
