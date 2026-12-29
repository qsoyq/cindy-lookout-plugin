import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import test from 'node:test'

const script = resolve('scripts/release.mjs')
const manifest = JSON.parse(readFileSync('lookout/ghost.json', 'utf8'))

// Exercise the same CLI as Actions. Git history is local and gh only returns fixture data.
function setup(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'lookout-workflow-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  mkdirSync(join(cwd, 'lookout'))
  const file = join(cwd, 'lookout/ghost.json')
  writeFileSync(file, JSON.stringify({ ...manifest, version: '0.1.0' }))
  git('add', 'lookout')
  git('-c', 'user.name=Fixture', '-c', 'user.email=ci@example.invalid', 'commit', '-qm', 'prior')
  const before = git('rev-parse', 'HEAD')
  writeFileSync(file, JSON.stringify({ ...manifest, version: '1.0.0' }))
  git('-c', 'user.name=Fixture', '-c', 'user.email=ci@example.invalid', 'commit', '-qam', 'bump')
  const head = git('rev-parse', 'HEAD')
  writeFileSync(
    join(cwd, 'gh'),
    `#!/bin/sh
case "$*" in
  *"/git/ref/heads/main"*) echo "$REMOTE_HEAD" ;;
  *"/pulls"*) printf '[{"merged_at":"date","base":{"ref":"main","repo":{"full_name":"example/lookout"}},"merge_commit_sha":"%s"}]' "$GITHUB_SHA" ;;
  *"/tags?"*) echo "$TAGS" ;;
  *"/releases?"*) echo "$RELEASES" ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o755 },
  )
  const run = (options = {}) => {
    const env = {
      PATH: cwd + delimiter + process.env.PATH,
      GITHUB_REPOSITORY: 'example/lookout',
      GITHUB_REF: 'refs/heads/main',
      GITHUB_SHA: head,
      REMOTE_HEAD: head,
      GITHUB_EVENT_NAME: 'push',
      BEFORE_SHA: before,
      GITHUB_OUTPUT: join(cwd, 'outputs'),
      GITHUB_STEP_SUMMARY: join(cwd, 'summary'),
      ...options,
    }
    writeFileSync(env.GITHUB_OUTPUT, '')
    execFileSync(process.execPath, [script, 'plan'], { cwd, env, stdio: 'pipe' })
    return readFileSync(env.GITHUB_OUTPUT, 'utf8')
  }
  return { run, head }
}

test('merged version bumps release automatically, unrelated pushes and reruns skip', (t) => {
  const { run, head } = setup(t)
  assert.match(run(), /should_release=true[\s\S]*tag=v1\.0\.0\n/)
  assert.match(run({ BEFORE_SHA: head }), /reason=version_unchanged/)
  assert.match(run({ BEFORE_SHA: '' }), /reason=no_prior_version/)
  assert.match(run({ TAGS: 'v1.0.0' }), /reason=tag_exists/)
  assert.match(run({ RELEASES: 'v1.0.0' }), /reason=release_exists/)
  assert.throws(() => run({ GITHUB_EVENT_NAME: 'pull_request' }), /Unsupported release event/)
})

test('manual first release pins main, current head and exact manifest version', (t) => {
  const { run } = setup(t)
  const first = (overrides) =>
    run({ GITHUB_EVENT_NAME: 'workflow_dispatch', BEFORE_SHA: '', FIRST_VERSION: '1.0.0', ...overrides })
  assert.match(first(), /should_release=true/)
  assert.match(first({ TAGS: 'v1.0.0' }), /reason=tag_exists/)
  assert.throws(() => first({ GITHUB_REF: 'refs/heads/topic' }), /requires the main branch/)
  assert.throws(() => first({ REMOTE_HEAD: 'different' }), /current main commit/)
  assert.throws(() => first({ FIRST_VERSION: '' }), /must match/)
  assert.throws(() => first({ FIRST_VERSION: '1.0.1' }), /must match/)
  assert.throws(() => first({ TAGS: 'v0.1.0' }), /before the first/)
  assert.throws(() => first({ RELEASES: 'v0.1.0' }), /before the first/)
})
