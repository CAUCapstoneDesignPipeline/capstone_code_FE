// Uses js-yaml from the frozen npm lockfile; no network/cloud interaction.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const yaml = require('js-yaml');
const root = '.github/workflows/';
// Third-party actions run with this repository's token: every one is pinned to a full commit.
for (const file of fs.readdirSync(root)) {
  const workflow = yaml.load(fs.readFileSync(root + file, 'utf8'));
  for (const job of Object.values(workflow.jobs)) {
    for (const step of job.steps || []) {
      if (step.uses) assert.match(step.uses, /@[a-f0-9]{40}$/, `Unpinned action in ${file}`);
    }
  }
}
const ci = yaml.load(fs.readFileSync(root + 'ci.yml', 'utf8'));
assert.ok(ci.jobs.verify.steps.some(step => step.run?.includes('npm run typecheck') && step.run.includes('npm test')));
// Production deploys only through the deploy repository's release workflow, after this repository's CI.
const release = yaml.load(fs.readFileSync(root + 'release.yml', 'utf8'));
assert.deepEqual(Object.keys(release.on), ['release', 'workflow_dispatch']);
assert.deepEqual(release.on.release.types, ['published']);
assert.equal(release.jobs.checks.uses, './.github/workflows/ci.yml');
assert.equal(release.jobs.release.needs, 'checks');
assert.equal(release.jobs.release.uses, 'CAUCapstoneDesignPipeline/capstone_deploy/.github/workflows/release.yml@main');
assert.equal(release.jobs.release.with.component, 'web');
console.log('Workflow action pins and release path checks passed');
