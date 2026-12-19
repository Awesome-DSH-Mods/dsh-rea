import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatDoctorReport,
  normalizeDoctorReport,
  providerState,
  runReaDoctor,
} from '../lib/doctor.js'

test('normalization classifies providers without inventing checks', () => {
  const report = normalizeDoctorReport({
    healthy: false,
    environment_healthy: false,
    checks: [
      { name: 'node', ok: true, detail: 'v24.24.0' },
      { name: 'host', ok: true, detail: 'linux' },
      { name: 'hopper', ok: false, classification: 'missing_analysis_engine', remediation: 'Install Hopper.' },
      { name: 'registration:dsh', ok: false, detail: 'not plugin-owned' },
      { name: 'skill:identity', ok: false, detail: 'not plugin-owned' },
    ],
    providerInspections: [
      { id: 'ghidra', configured: true, available: true, providerVersion: '12.2', checks: [{ name: 'configuration', ok: true }] },
      { id: 'jadx', configured: true, available: false, providerVersion: null, checks: [{ name: 'configuration', ok: false, code: 'version_mismatch' }] },
      { id: 'ida', configured: false, available: false, providerVersion: null, checks: [{ name: 'registration', ok: false }] },
      { id: 'kuna', configured: false, available: false, providerVersion: null, checks: [] },
    ],
    identity: { cli_package_version: '7.2.0' },
  })
  assert.equal(report.version, '7.2.0')
  assert.deepEqual(report.providers.map((provider) => provider.id), ['ghidra', 'hopper', 'ida', 'jadx', 'kuna'])
  assert.deepEqual(report.providers.map((provider) => provider.state), ['ready', 'not-ready', 'missing', 'unavailable', 'missing'])
  assert.deepEqual(report.runtimeChecks.map((check) => check.name), ['node', 'host'])
  assert.equal(report.providers[1].name, 'Hopper')
  assert.equal(report.providers[0].version, '12.2')

  assert.equal(providerState({ available: true }), 'ready')
  assert.equal(providerState({ available: false, configured: false }), 'missing')
  assert.equal(providerState({ available: false, configured: true }), 'unavailable')
  assert.equal(providerState({ available: false, configured: null }), 'not-ready')
})

test('real doctor output is normalized and omits setup-owned client/skill noise', async () => {
  const report = await runReaDoctor()
  assert.equal(report.version, '7.2.0')
  assert.deepEqual(report.providers.map((provider) => provider.id), ['ghidra', 'hopper', 'ida', 'jadx', 'kuna'])
  assert.ok(report.runtimeChecks.some((check) => check.name === 'node' && check.ok === true))
  assert.ok(report.runtimeChecks.some((check) => check.name === 'host' && check.ok === true))
  for (const provider of report.providers) {
    assert.ok(['ready', 'missing', 'unavailable', 'not-ready'].includes(provider.state))
    assert.ok(Array.isArray(provider.checks))
  }
  const text = formatDoctorReport(report)
  assert.match(text, /^REA 7\.2\.0 provider check: \d\/5 providers ready\./)
  assert.match(text, /Ghidra/)
  assert.match(text, /Hopper/)
  assert.doesNotMatch(text, /registration:antigravity|skill:identity/)
})

test('doctor honors a pre-aborted signal', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(runReaDoctor({ signal: controller.signal }), /cancelled/)
})
