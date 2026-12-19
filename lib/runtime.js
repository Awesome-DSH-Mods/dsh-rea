/**
 * Shared runtime facts for the dsh-rea bundle.
 *
 * Everything here is local and read-only. The pinned `rea-agents` package is
 * the single source of the REA runtime, CLI, bridge helpers, and workflow
 * skill; this module only locates and validates that one installation.
 */

import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)

export const PLUGIN_ROOT = fileURLToPath(new URL('../', import.meta.url))
const ownPackage = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8'))

export const PLUGIN_NAME = ownPackage.name
export const PLUGIN_VERSION = ownPackage.version
export const EXPECTED_REA_VERSION = '7.2.0'
export const ROW_ID = 'dsh-rea'
export const MCP_ROW_ID = 'dsh-rea-mcp'
export const SKILL_NAME = 'reverse-engineer-anything'
export const SKILL_PROVIDER_NAME = 'dsh-rea'
export const DIAGNOSTICS_ROUTE = '/__dsh-rea'

const packageJsonPath = require.resolve('rea-agents/package.json')
export const REA_PACKAGE_ROOT = dirname(packageJsonPath)
export const REA_PACKAGE_JSON = packageJsonPath
export const REA_ENTRY = join(REA_PACKAGE_ROOT, 'scripts', 'rea.mjs')
export const REA_SKILL_DIR = join(REA_PACKAGE_ROOT, 'skills', SKILL_NAME)
export const CLI_LAUNCHER = join(PLUGIN_ROOT, 'bin', 'rea.mjs')
export const MCP_LAUNCHER = join(PLUGIN_ROOT, 'bin', 'mcp.mjs')

/** Read the installed REA package manifest. */
export function readReaPackage() {
  return JSON.parse(readFileSync(REA_PACKAGE_JSON, 'utf8'))
}

/** Verify that the dependency is present and is the exact pinned release. */
export function verifyReaInstallation() {
  let pkg
  try {
    pkg = readReaPackage()
  } catch (cause) {
    throw new Error(
      `The bundled rea-agents package cannot be read at ${REA_PACKAGE_JSON}. Reinstall ${PLUGIN_NAME}.`,
      { cause },
    )
  }
  if (pkg.version !== EXPECTED_REA_VERSION) {
    throw new Error(
      `This ${PLUGIN_NAME} build requires rea-agents@${EXPECTED_REA_VERSION}, but ${pkg.version ?? 'an unknown version'} is installed. Reinstall the plugin instead of mixing REA versions.`,
    )
  }
  if (!existsSync(REA_ENTRY)) {
    throw new Error(
      `The installed rea-agents@${EXPECTED_REA_VERSION} package is missing scripts/rea.mjs. Reinstall ${PLUGIN_NAME}.`,
    )
  }
  if (!existsSync(join(REA_SKILL_DIR, 'SKILL.md'))) {
    throw new Error(
      `The installed rea-agents@${EXPECTED_REA_VERSION} package is missing its ${SKILL_NAME} skill. Reinstall ${PLUGIN_NAME}.`,
    )
  }
  return {
    packageRoot: REA_PACKAGE_ROOT,
    packageVersion: pkg.version,
    entry: REA_ENTRY,
    skillDirectory: REA_SKILL_DIR,
  }
}

/**
 * The environment the DSH MCP client gives the REA server: ambient DSH_*
 * names and credential-shaped names are scrubbed, everything else is kept,
 * and explicit launch overrides are applied on top.
 */
export function childEnvironment(base = process.env) {
  const env = {}
  for (const [key, value] of Object.entries(base)) {
    if (typeof value !== 'string') continue
    if (key.startsWith('DSH_')) continue
    if (/KEY|PASSWORD|SECRET|TOKEN/i.test(key)) continue
    env[key] = value
  }
  env.ELECTRON_RUN_AS_NODE = '1'
  return env
}

export function quotePosix(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`
}

export function quotePowerShell(value) {
  return `'${String(value).replaceAll("'", "''")}'`
}

/** Exact invocations of the bundled CLI through DSH's own runtime. */
export function cliInvocations() {
  return {
    posix: `ELECTRON_RUN_AS_NODE=1 ${quotePosix(process.execPath)} ${quotePosix(CLI_LAUNCHER)}`,
    powershell: `$env:ELECTRON_RUN_AS_NODE='1'; & ${quotePowerShell(process.execPath)} ${quotePowerShell(CLI_LAUNCHER)}`,
  }
}

export function shellCommandForPlatform(platform = process.platform) {
  return platform === 'win32' ? cliInvocations().powershell : cliInvocations().posix
}

export function skillResourceBase() {
  return { kind: 'directory', path: REA_SKILL_DIR.split(sep).join('/') }
}

/**
 * Maintenance commands that would conflict with plugin ownership if they ran
 * from the bundled copy. Help output remains available.
 */
export function maintenanceCommandGuard(args) {
  if (args.some((arg) => arg === '--help' || arg === '-h')) return undefined
  const first = args[0]
  if (first === 'setup' || first === 'update' || first === 'uninstall') return first
  if (first === 'mcp' && args[1] === 'add') return 'mcp add'
  return undefined
}

export function maintenanceGuardMessage(command) {
  return [
    `The bundled REA CLI belongs to the DeepSeek Harness plugin ${PLUGIN_NAME}.`,
    `\`rea ${command}\` is disabled here because DSH Plugin Manager owns this installation and its MCP registration.`,
    'Manage or repair the plugin from DSH: open Plugins, run `/rea-doctor`, or use `dsh plugin --profile <profile> ...`.',
    'Running REA setup against DSH would create a second `rea` server registration that conflicts with this plugin.',
    'Every analysis, evidence, environment, configuration, and doctor command remains available from this bundled CLI.',
  ].join('\n')
}

function dshHome() {
  const value = process.env.DSH_HOME
  return value !== undefined && value.trim() !== '' ? value : join(homedir(), '.dsh')
}

function agentsHome() {
  const value = process.env.DSH_AGENTS_HOME
  return value !== undefined && value.trim() !== '' ? value : join(homedir(), '.agents')
}

/**
 * User-level skill copies outrank a bundled skill in DSH. Report copies that
 * could shadow this plugin's provider so the diagnostics page can explain it.
 */
export function findShadowingSkillCopies() {
  const candidates = [
    join(dshHome(), 'skills', SKILL_NAME, 'SKILL.md'),
    join(agentsHome(), 'skills', SKILL_NAME, 'SKILL.md'),
  ]
  return candidates.filter((path) => existsSync(path))
}

export function runtimeFacts() {
  let installed = null
  let error = undefined
  try {
    installed = verifyReaInstallation()
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause)
  }
  return {
    plugin: {
      name: PLUGIN_NAME,
      version: PLUGIN_VERSION,
      root: PLUGIN_ROOT,
    },
    rea: {
      expectedVersion: EXPECTED_REA_VERSION,
      installedVersion: installed?.packageVersion ?? null,
      packageRoot: REA_PACKAGE_ROOT,
      entry: REA_ENTRY,
      verified: installed !== null,
      error,
    },
    node: {
      version: process.versions.node,
      executable: process.execPath,
      electron: typeof process.versions.electron === 'string' ? process.versions.electron : null,
      platform: process.platform,
      arch: process.arch,
    },
    cli: {
      launcher: CLI_LAUNCHER,
      mcpLauncher: MCP_LAUNCHER,
      invocations: cliInvocations(),
    },
  }
}
