import assert from 'node:assert/strict'
import test from 'node:test'
import { apply } from '../index.js'
import { DIAGNOSTICS_ROUTE } from '../lib/runtime.js'

function makeServices() {
  const shared = {
    skillProviders: [],
    sections: [],
    commands: [],
    routes: [],
    cleanups: [],
    tools: [{ name: 'mcp__rea__load_tools' }, { name: 'mcp__rea__unknown' }, { name: 'read' }],
  }
  const services = {
    skills: {
      registerProvider(create) {
        const provider = create({ signal: new AbortController().signal, invalidate() {} })
        shared.skillProviders.push(provider)
        return () => {}
      },
    },
    systemPrompt: {
      section(section) {
        shared.sections.push(section)
        return () => {}
      },
    },
    commands: {
      register(definition) {
        shared.commands.push(definition)
        return () => {}
      },
    },
    webServer: {
      register(route) {
        shared.routes.push(route)
        return () => {}
      },
    },
    tools: {
      getAll() {
        return shared.tools
      },
    },
  }
  return { shared, services }
}

function makeContext(services, shared) {
  const ctx = {
    logger: { warn() {}, error() {}, info() {} },
    get(name) {
      return services[name]
    },
    effect(callback) {
      const disposer = callback()
      if (typeof disposer === 'function') shared.cleanups.push(disposer)
      return disposer
    },
    inject(names, callback) {
      if (!names.every((name) => services[name] !== undefined)) return
      const child = makeContext(services, shared)
      for (const name of names) child[name] = services[name]
      callback(child)
    },
  }
  return ctx
}

function makeResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = String(value)
    },
    end(chunk = '') {
      this.body += chunk
    },
  }
}

test('the Host plugin registers the skill, guidance, commands, and owner-only routes', async () => {
  const { shared, services } = makeServices()
  const ctx = makeContext(services, shared)
  apply(ctx)

  assert.equal(shared.skillProviders.length, 1)
  assert.equal(shared.skillProviders[0].name, 'dsh-rea')
  const skillCandidates = await shared.skillProviders[0].list({})
  assert.equal(skillCandidates.length, 1)
  assert.equal(skillCandidates[0].name, 'reverse-engineer-anything')

  assert.equal(shared.sections.length, 1)
  const section = shared.sections[0]
  assert.equal(section.name, 'plugin:dsh-rea')
  assert.match(section.text, /mcp__rea__load_tools/)
  assert.match(section.text, /ELECTRON_RUN_AS_NODE=1/)
  assert.match(section.text, /rea-agents setup\/update/)

  assert.equal(shared.commands.length, 7)
  const names = shared.commands.map((command) => command.name)
  assert.equal(new Set(names).size, names.length)
  for (const expected of [
    'rea-doctor',
    'rea-investigate-feature',
    'rea-compare-application-versions',
    'rea-verify-reconstruction',
    'rea-trace-crash',
    'rea-audit-residual-unknowns',
    'rea-prepare-bounded-process-capture',
  ]) {
    assert.ok(names.includes(expected), `missing command ${expected}`)
  }

  assert.equal(shared.routes.length, 1)
  const route = shared.routes[0]
  assert.equal(route.kind, 'prefix')
  assert.equal(route.path, DIAGNOSTICS_ROUTE)
  assert.equal(route.auth, 'required')

  const doctorCommand = shared.commands.find((command) => command.name === 'rea-doctor')
  const doctorResult = await doctorCommand.handler({ signal: new AbortController().signal })
  assert.equal(doctorResult.kind, 'success')
  assert.match(doctorResult.text, /^REA 7\.2\.0 provider check:/)
  assert.match(doctorResult.text, /Ghidra/)

  const owner = { principal: { kind: 'owner' } }
  const statusResponse = makeResponse()
  await route.handler(
    { method: 'GET', url: `${DIAGNOSTICS_ROUTE}/status` },
    statusResponse,
    owner,
  )
  assert.equal(statusResponse.statusCode, 200)
  const status = JSON.parse(statusResponse.body)
  assert.equal(status.ok, true)
  assert.equal(status.runtime.rea.installedVersion, '7.2.0')
  assert.equal(status.mcp.server.ok, true)
  assert.equal(status.mcp.server.toolCount, 288)
  assert.equal(status.mcp.registeredTools.visibleCount, 2)
  assert.equal(status.skill.providerRegistered, true)
  assert.equal(status.workflows.length, 6)
  assert.deepEqual(status.warnings, [])

  const doctorResponse = makeResponse()
  await route.handler(
    { method: 'GET', url: `${DIAGNOSTICS_ROUTE}/doctor` },
    doctorResponse,
    owner,
  )
  assert.equal(doctorResponse.statusCode, 200)
  const doctor = JSON.parse(doctorResponse.body)
  assert.equal(doctor.ok, true)
  assert.equal(doctor.doctor.version, '7.2.0')
  assert.equal(doctor.doctor.providers.length, 5)

  const forbidden = makeResponse()
  await route.handler(
    { method: 'GET', url: `${DIAGNOSTICS_ROUTE}/status` },
    forbidden,
    { principal: { kind: 'guest' } },
  )
  assert.equal(forbidden.statusCode, 403)
  assert.equal(JSON.parse(forbidden.body).ok, false)

  const missingPeer = makeResponse()
  await route.handler(
    { method: 'GET', url: `${DIAGNOSTICS_ROUTE}/status` },
    missingPeer,
  )
  assert.equal(missingPeer.statusCode, 403)

  const wrongMethod = makeResponse()
  await route.handler(
    { method: 'POST', url: `${DIAGNOSTICS_ROUTE}/status` },
    wrongMethod,
    owner,
  )
  assert.equal(wrongMethod.statusCode, 405)
  assert.equal(wrongMethod.headers.allow, 'GET')

  const notFound = makeResponse()
  await route.handler(
    { method: 'GET', url: `${DIAGNOSTICS_ROUTE}/nope` },
    notFound,
    owner,
  )
  assert.equal(notFound.statusCode, 404)
})

test('a prompt command validates input, renders the live template, and steers the agent', async () => {
  const { shared, services } = makeServices()
  apply(makeContext(services, shared))
  const command = shared.commands.find((item) => item.name === 'rea-investigate-feature')
  const steered = []
  const agent = { steer: (message) => steered.push(message) }
  const signal = new AbortController().signal

  const invalid = await command.handler({ agent, rawInput: '', signal })
  assert.equal(invalid.kind, 'error')
  assert.match(invalid.text, /Missing required argument: --feature/)
  assert.match(invalid.text, /Usage: \/rea-investigate-feature/)
  assert.equal(steered.length, 0)

  const result = await command.handler({ agent, rawInput: 'offline search', signal })
  assert.equal(result.kind, 'success')
  assert.match(result.text, /Investigate a feature/)
  assert.equal(steered.length, 1)
  const message = steered[0]
  assert.equal(message.role, 'user')
  assert.equal(message.source.kind, 'user')
  assert.equal(typeof message.id, 'string')
  assert.equal(message.content.length, 1)
  assert.equal(message.content[0].type, 'text')
  assert.match(message.content[0].text, /# Investigate a feature/)
  assert.match(message.content[0].text, /offline search/)
})

test('optional services are tolerated when absent', () => {
  const { shared, services } = makeServices()
  for (const name of ['skills', 'systemPrompt', 'commands', 'webServer']) delete services[name]
  apply(makeContext(services, shared))
  assert.equal(shared.skillProviders.length, 0)
  assert.equal(shared.commands.length, 0)
  assert.equal(shared.routes.length, 0)
  assert.equal(shared.sections.length, 0)
})
