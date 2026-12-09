import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = 'H0Imes/Checker-App';
const repo = `repos/${repository}`;
const branch = 'main';
const feedPath = 'release/spar-prices.json';
const catalogPath = 'tool/spar-price-articles.json';
const unitsPath = 'tool/spar-verified-kilo.json';
const day = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Europe/Vienna'});

function github(args, input) {
  return execFileSync(process.env.CHECKER_GH_PATH ?? 'gh', ['api', ...args], {
    input, maxBuffer: 8 * 1024 * 1024, timeout: 60000, windowsHide: true,
  });
}

function branchHead() {
  return github([`${repo}/git/ref/heads/${branch}`, '--jq', '.object.sha']).toString().trim();
}

function contents(path, ref) {
  return github([`${repo}/contents/${path}?ref=${ref}`, '-H', 'Accept: application/vnd.github.raw+json']);
}

function isToday(feed) {
  const timestamp = Date.parse(feed.checkedAt);
  return Number.isFinite(timestamp) && day.format(timestamp) === day.format() &&
    ['spar', 'interspar'].every(retailer => Object.keys(feed.products?.[retailer] ?? {}).length > 0);
}

async function publish() {
  const base = branchHead();
  const previous = contents(feedPath, base);
  if (isToday(JSON.parse(previous))) {
    console.log('Both stores already have a feed dated today in Vienna.');
    return;
  }

  const catalog = contents(catalogPath, base);
  const units = contents(unitsPath, base);
  const dir = await mkdtemp(join(tmpdir(), 'checker-spar-'));
  const output = join(dir, 'feed.json');
  const articles = join(dir, 'catalog.json');
  const verified = join(dir, 'units.json');
  try {
    await writeFile(articles, catalog);
    await writeFile(verified, units);
    const refresh = fileURLToPath(new URL('./refresh-spar-prices.mjs', import.meta.url));
    const result = spawnSync(process.execPath, [refresh, output, articles, verified], {
      stdio: 'inherit', windowsHide: true,
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Produktwelt refresh exited with status ${result.status}.`);

    const feed = await readFile(output);
    if (!isToday(JSON.parse(feed))) throw new Error('The refresh crossed midnight in Vienna.');
    const latest = branchHead();
    if (latest !== base) {
      const currentFeed = contents(feedPath, latest);
      if (isToday(JSON.parse(currentFeed))) {
        console.log('Another refresh published today’s feed.');
        return;
      }
      if (!currentFeed.equals(previous) || !contents(catalogPath, latest).equals(catalog) ||
          !contents(unitsPath, latest).equals(units)) {
        throw new Error('The feed or catalog changed during the refresh. Retry against the new version.');
      }
    }
    const payload = JSON.stringify({
      query: 'mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }',
      variables: {input: {
        branch: {repositoryNameWithOwner: repository, branchName: branch},
        expectedHeadOid: latest,
        message: {headline: 'Refresh SPAR and INTERSPAR prices'},
        fileChanges: {additions: [{path: feedPath, contents: feed.toString('base64')}]},
      }},
    });
    const response = github(['graphql', '--input', '-', '--jq', '.data.createCommitOnBranch.commit.oid'], payload);
    const sha = response.toString().trim();
    if (!contents(feedPath, sha).equals(feed)) throw new Error('Published feed verification failed.');
    console.log(`Published and verified https://github.com/${repository}/commit/${sha}`);
  } finally {
    for (const path of [output, `${output}.tmp`, articles, verified]) {
      await unlink(path).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
    await rmdir(dir);
  }
}

await publish();
