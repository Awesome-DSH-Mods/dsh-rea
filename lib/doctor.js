/**
 * Provider readiness through REA's own doctor contract.
 *
 * Version gates, remediation wording, and host checks stay owned by the
 * pinned rea-agents package. The plugin only invokes the bundled CLI with the
 * same scrubbed environment as the MCP server and presents the result.
 */

import { spawn } from 'node:child_process'
import { PLUGIN_ROOT, CLI_LAUNCHER, childEnvironment } from './runtime.js'

const PROVIDER_NAMES = {
  ghidra: 'Ghidra',
  hopper: 'Hopper',
  ida: 'IDA',
  jadx: 'JADX',
  kuna: 'Kuna',
}

const PROVIDER_ORDER = ['ghidra', 'hopper', 'ida', 'jadx', 'kuna']

function normalizeCheck(check) {
  if (!check || typeof check !== 'object') return null
  return {
    name: typeof check.name === 'string' ? check.name : 'check',
    ok: check.ok === true,
    code: typeof check.code === 'string' ? check.code : null,
    classification: typeof check.classification === 'string' ? check.classification : null,
    detail: typeof check.detail === 'string' ? check.detail : null,
    remediation: typeof check.remediation === 'string' ? check.remediation : null,
  }
}

function normalizeCheckList(value) {
  if (!Array.isArray(value)) return []
  return value.map(normalizeCheck).filter((check) => check !== null)
}

/** Map one normalized provider inspection to a small UI-ready state. */
export function providerState(provider) {
  if (provider.available === true) return 'ready'
  if (provider.configured === false) return 'missing'
  if (provider.configured === true) return 'unavailable'
  return 'not-ready'
}

/** Normalize doctor JSON without inventing checks or rewriting remediation. */
export function normalizeDoctorReport(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('REA doctor returned an invalid JSON report.')
  }
  const rawChecks = Array.isArray(raw.checks) ? raw.checks : []
  const runtimeChecks = rawChecks
    .filter((check) => check && (check.name === 'node' || check.name === 'host'))
    .map(normalizeCheck)
    .filter((check) => check !== null)

  const providers = new Map()
  for (const inspection of Array.isArray(raw.providerInspections) ? raw.providerInspections : []) {
    if (!inspection || typeof inspection.id !== 'string') continue
    const checks = normalizeCheckList(inspection.checks)
    const provider = {
      id: inspection.id,
      name: PROVIDER_NAMES[inspection.id] ?? inspection.id,
      configured: typeof inspection.configured === 'boolean' ? inspection.configured : null,
      available: inspection.available === true,
      version: typeof inspection.providerVersion === 'string' ? inspection.providerVersion : null,
      checks,
    }
    provider.state = providerState(provider)
    providers.set(provider.id, provider)
  }

  const hopperCheck = normalizeCheck(rawChecks.find((check) => check && check.name === 'hopper'))
  if (hopperCheck !== null && !providers.has('hopper')) {
    const provider = {
      id: 'hopper',
      name: PROVIDER_NAMES.hopper,
      configured: hopperCheck.ok ? true : null,
      available: hopperCheck.ok,
      version: null,
      checks: [hopperCheck],
    }
    provider.state = providerState(provider)
    providers.set('hopper', provider)
  }

  const orderedProviders = [
    ...PROVIDER_ORDER.flatMap((id) => {
      const provider = providers.get(id)
      return provider === undefined ? [] : [provider]
    }),
    ...[...providers.values()]
      .filter((provider) => !PROVIDER_ORDER.includes(provider.id))
      .sort((left, right) => left.id.localeCompare(right.id)),
  ]

  return {
    version: typeof raw.identity?.cli_package_version === 'string'
      ? raw.identity.cli_package_version
      : null,
    healthy: raw.healthy === true,
    environmentHealthy: raw.environment_healthy === true,
    runtimeChecks,
    providers: orderedProviders,
  }
}

function commandFailure(code, signalName, stderr, timedOut, cancelled) {
  if (cancelled) return 'REA doctor was cancelled.'
  if (timedOut) return 'REA doctor did not finish in time.'
  const suffix = stderr.trim() === '' ? '' : ` ${stderr.trim().slice(-1200)}`
  return `REA doctor failed (${signalName ?? `exit ${String(code)}`}).${suffix}`
}

/**
 * Run `rea doctor --json` with the bundled CLI and the MCP server's
 * environment. Doctor exits 1 for an unhealthy audit, so both 0 and 1 are
 * parsed as reports when stdout contains valid JSON.
 */
export function runReaDoctor(options = {}) {
  const timeoutMs = options.timeoutMs ?? 30_000
  const externalSignal = options.signal
  return new Promise((resolve, reject) => {
    if (externalSignal?.aborted) {
      reject(new Error('REA doctor was cancelled.'))
      return
    }

    const child = spawn(process.execPath, [CLI_LAUNCHER, 'doctor', '--json'], {
      cwd: PLUGIN_ROOT,
      env: childEnvironment(),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })

    let stdout = ''
    let stderr = ''
    let settled = false
    let timedOut = false
    let cancelled = false

    const finish = (callback, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      externalSignal?.removeEventListener('abort', onAbort)
      callback(value)
    }
    const stop = () => {
      try {
        child.kill()
      } catch {
        // The close event still settles the operation.
      }
    }
    const onAbort = () => {
      cancelled = true
      stop()
    }
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, timeoutMs)

    externalSignal?.addEventListener('abort', onAbort, { once: true })
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      if (stdout.length < 8 * 1024 * 1024) stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
      if (stderr.length > 8000) stderr = stderr.slice(-8000)
    })
    child.on('error', (cause) => {
      finish(reject, new Error(`REA doctor could not start: ${cause.message}`, { cause }))
    })
    child.on('close', (code, signalName) => {
      if (cancelled || timedOut) {
        finish(reject, new Error(commandFailure(code, signalName, stderr, timedOut, cancelled)))
        return
      }
      if (code !== 0 && code !== 1) {
        finish(reject, new Error(commandFailure(code, signalName, stderr, false, false)))
        return
      }
      try {
        const parsed = JSON.parse(stdout)
        finish(resolve, normalizeDoctorReport(parsed))
      } catch (cause) {
        const detail = stderr.trim() === '' ? '' : ` Server output: ${stderr.trim().slice(-1200)}`
        finish(
          reject,
          new Error(`REA doctor did not return a JSON report (exit ${String(code)}).${detail}`, { cause }),
        )
      }
    })
  })
}

function trimRemediation(text, limit = 700) {
  if (typeof text !== 'string') return null
  const trimmed = text.trim()
  if (trimmed === '') return null
  return trimmed.length <= limit ? trimmed : `${trimmed.slice(0, limit - 1)}…`
}

/** Compact human-facing report for the `/rea-doctor` slash command. */
export function formatDoctorReport(report) {
  const lines = []
  const ready = report.providers.filter((provider) => provider.state === 'ready').length
  lines.push(
    `REA ${report.version ?? 'runtime'} provider check: ${ready}/${report.providers.length} providers ready.`,
  )
  for (const check of report.runtimeChecks) {
    lines.push(`- ${check.ok ? 'ok' : 'problem'}: ${check.name}${check.detail ? ` — ${check.detail}` : ''}`)
  }
  for (const provider of report.providers) {
    const label = provider.state === 'ready'
      ? 'ready'
      : provider.state === 'missing'
        ? 'not configured'
        : provider.state === 'unavailable'
          ? 'unavailable'
          : 'not ready'
    const primary = provider.checks[0]
    const detail = primary?.detail ?? primary?.remediation ?? ''
    lines.push(`- ${label}: ${provider.name}${provider.version ? ` ${provider.version}` : ''}${detail ? ` — ${detail}` : ''}`)
    if (provider.state !== 'ready' && primary?.remediation) {
      const remediation = trimRemediation(primary.remediation)
      if (remediation !== null) lines.push(`  Next step: ${remediation}`)
    }
  }
  lines.push('Providers are installed separately from REA. Configure them with environment variables or `rea config --set NAME=VALUE`; this plugin does not bundle or install commercial engines.')
  return lines.join('\n')
}
