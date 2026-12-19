import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  CLI_LAUNCHER,
  EXPECTED_REA_VERSION,
  PLUGIN_NAME,
  findShadowingSkillCopies,
  verifyReaInstallation,
} from '../lib/runtime.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function runCli(args) {
  return spawnSync(process.execPath, [CLI_LAUNCHER, ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30_000,
  })
}

test('the package pins the exact REA and MCP SDK releases', async () => {
  const manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
  assert.equal(manifest.name, PLUGIN_NAME)
  assert.equal(manifest.dependencies['rea-agents'], EXPECTED_REA_VERSION)
  assert.equal(manifest.dependencies['@modelcontextprotocol/client'], '2.4.0')
  assert.equal(manifest.engines.dsh, '^0.3.0-rc.4')
  assert.equal(manifest.peerDependencies, undefined)
})

test('the pinned REA installation validates and contains the packaged skill and CLI', () => {
  const info = verifyReaInstallation()
  assert.equal(info.packageVersion, '7.2.0')
  assert.ok(info.entry.endsWith('scripts/rea.mjs'))
  assert.ok(info.skillDirectory.endsWith('skills/reverse-engineer-anything'))
})

test('bundled CLI forwards normal commands', () => {
  const version = runCli(['--version'])
  assert.equal(version.status, 0, version.stderr)
  assert.equal(version.stdout.trim(), '7.2.0')

  const help = runCli(['--help'])
  assert.equal(help.status, 0, help.stderr)
  assert.match(help.stdout, /Reverse Engineer Anything/i)
})

test('bundled CLI blocks plugin-owned maintenance commands', () => {
  for (const command of [['setup'], ['update'], ['uninstall'], ['mcp', 'add']]) {
    const result = runCli(command)
    assert.equal(result.status, 1, `${command.join(' ')} should be blocked`)
    assert.match(result.stderr, /DSH Plugin Manager owns this installation/)
    assert.match(result.stderr, /plugin @awesome-dsh-mods\/dsh-rea/)
  }
  const help = runCli(['update', '--help'])
  assert.equal(help.status, 0, help.stderr)
  assert.match(help.stdout, /Update this REA installation/)
})

test('bundled CLI still runs doctor and emits REA JSON', () => {
  const result = runCli(['doctor', '--json'])
  // Exit 1 means an audit check failed on this machine, which is allowed.
  assert.ok(result.status === 0 || result.status === 1, `exit ${result.status}: ${result.stderr}`)
  const report = JSON.parse(result.stdout)
  assert.equal(report.identity?.cli_package_version, '7.2.0')
  assert.ok(Array.isArray(report.checks))
})

test('shadowing skill lookup honors DSH_HOME and DSH_AGENTS_HOME', async () => {
  const fs = await import('node:fs/promises')
  const os = await import('node:os')
  const temp = await fs.mkdtemp(`${os.tmpdir()}/dsh-rea-skills-`)
  const previousHome = process.env.DSH_HOME
  const previousAgents = process.env.DSH_AGENTS_HOME
  try {
    process.env.DSH_HOME = `${temp}/home`
    process.env.DSH_AGENTS_HOME = `${temp}/agents`
    assert.deepEqual(findShadowingSkillCopies(), [])
    await fs.mkdir(`${temp}/agents/skills/reverse-engineer-anything`, { recursive: true })
    await fs.writeFile(`${temp}/agents/skills/reverse-engineer-anything/SKILL.md`, '---\nname: reverse-engineer-anything\ndescription: test\n---\nbody\n')
    assert.deepEqual(findShadowingSkillCopies(), [`${temp}/agents/skills/reverse-engineer-anything/SKILL.md`])
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    if (previousAgents === undefined) delete process.env.DSH_AGENTS_HOME
    else process.env.DSH_AGENTS_HOME = previousAgents
    await fs.rm(temp, { recursive: true, force: true })
  }
})
