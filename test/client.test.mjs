import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

test('the browser module registers both plugin-page cards and complete dictionaries', async () => {
  const source = await readFile(resolve(root, 'client.js'), 'utf8')
  let registered
  const window = {
    __ModuleLoader__: {
      load(module) {
        registered = module
      },
    },
  }
  vm.runInNewContext(source, { window, console })
  assert.equal(registered.id, '@awesome-dsh-mods/dsh-rea')
  assert.equal(typeof registered.factory, 'function')

  const React = {
    Fragment: Symbol('Fragment'),
    createElement() { return null },
    useEffect() {},
    useState() { return [undefined, () => {}] },
  }
  const clientModule = registered.factory((specifier) => {
    assert.equal(specifier, 'react')
    return React
  })
  assert.equal(Array.from(clientModule.inject).join(','), 'slots,locale')
  assert.equal(typeof clientModule.apply, 'function')

  const registrations = []
  const dictionaries = []
  clientModule.apply({
    effect(callback) {
      callback()
    },
    locale: {
      register(namespace, value) {
        dictionaries.push({ namespace, value })
        return () => {}
      },
      bind() {
        return (key) => key
      },
    },
    slots: {
      inject(name, callback) {
        return callback()
      },
      register(meta, component) {
        registrations.push({ meta, component })
        return () => {}
      },
    },
  })

  assert.equal(registrations.length, 2)
  const bundle = registrations.find((entry) => entry.meta.name === 'plugins.bundle.config')
  const row = registrations.find((entry) => entry.meta.name === 'plugins.row.config')
  assert.equal(bundle.meta.key, '@awesome-dsh-mods/dsh-rea')
  assert.equal(row.meta.key, '@awesome-dsh-mods/dsh-rea#dsh-rea')
  assert.equal(typeof bundle.component, 'function')
  assert.equal(row.component, bundle.component)

  assert.equal(dictionaries.length, 1)
  assert.equal(dictionaries[0].namespace, 'dshRea')
  const { en, zh } = dictionaries[0].value
  assert.deepEqual(Object.keys(en), Object.keys(zh))
  assert.ok(Object.keys(en).length > 30)
  assert.match(en.toolsValue, /\{count\}/)
  assert.match(zh.toolsValue, /\{count\}/)
})

test('the diagnostics card renders loading, ready, warning, provider, and summary states', async () => {
  const source = await readFile(resolve(root, 'client.js'), 'utf8')
  const stateQueue = []
  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
    useEffect() {},
    useState(initial) {
      if (stateQueue.length === 0) return [initial, () => {}]
      return [stateQueue.shift(), () => {}]
    },
  }
  let registered
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load(module) { registered = module } } },
    console,
  })
  const clientModule = registered.factory((specifier) => {
    assert.equal(specifier, 'react')
    return React
  })

  let component
  const dictionaries = {}
  clientModule.apply({
    effect(callback) { callback() },
    locale: {
      register(namespace, value) {
        dictionaries[namespace] = value
        return () => {}
      },
      bind(namespace) {
        return (key, variables) => {
          const template = dictionaries[namespace]?.en?.[key]
          return typeof template === 'string'
            ? template.replace(/\{(\w+)\}/g, (match, name) => String(variables?.[name] ?? match))
            : key
        }
      },
    },
    slots: {
      inject(name, callback) { return callback() },
      register(meta, value) {
        if (meta.name === 'plugins.bundle.config') component = value
        return () => {}
      },
    },
    effectHook: undefined,
  })

  const render = (view, states) => {
    stateQueue.splice(0, stateQueue.length, ...states)
    return component({ view })
  }
  const allText = (node) => {
    if (node === null || node === undefined || node === false || node === true) return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(allText).join(' ')
    return allText(node.children ?? [])
  }

  const loading = render('page', [
    { phase: 'loading' },
    { phase: 'loading' },
    0,
  ])
  assert.match(allText(loading), /Checking the bundled REA runtime/)

  const statusData = {
    ok: true,
    runtime: {
      rea: { verified: true, installedVersion: '7.2.0', expectedVersion: '7.2.0' },
      node: { version: '24.24.0', platform: 'linux' },
      cli: { invocations: { posix: "ELECTRON_RUN_AS_NODE=1 '/node' '/rea.mjs'", powershell: "$env:ELECTRON_RUN_AS_NODE='1'; & '/node' '/rea.mjs'" } },
    },
    skill: { providerRegistered: true, shadowingCopies: [] },
    mcp: {
      server: { ok: true, toolCount: 288, promptCount: 6 },
      registeredTools: { available: true, visibleCount: 1, loaderRegistered: true },
    },
    workflows: [{ command: '/rea-investigate-feature', title: 'Investigate a feature' }],
    warnings: [],
  }
  const doctorData = {
    version: '7.2.0',
    providers: [
      { id: 'ghidra', name: 'Ghidra', state: 'ready', version: '12.2', checks: [{ detail: 'ready' }] },
      { id: 'hopper', name: 'Hopper', state: 'missing', version: null, checks: [{ detail: 'not configured', remediation: 'Install Hopper.' }] },
    ],
  }
  const ready = render('page', [
    { phase: 'ready', data: statusData },
    { phase: 'ready', data: doctorData },
    0,
  ])
  const readyText = allText(ready)
  assert.match(readyText, /Connected/)
  assert.match(readyText, /288 tools/)
  assert.match(readyText, /6 commands/)
  assert.match(readyText, /reverse-engineer-anything/)
  assert.match(readyText, /on-demand loader/)
  assert.match(readyText, /rea-agents 7\.2\.0/)
  assert.match(readyText, /Ghidra 12\.2/)
  assert.match(readyText, /Hopper/)
  assert.match(readyText, /not configured/)
  assert.match(readyText, /Install Hopper\./)
  assert.match(readyText, /\/rea-investigate-feature/)

  const warnedData = {
    ...statusData,
    warnings: ['A user-level copy of the skill outranks the bundled skill.'],
  }
  const warned = render('page', [
    { phase: 'ready', data: warnedData },
    { phase: 'ready', data: doctorData },
    0,
  ])
  assert.match(allText(warned), /Needs attention/)
  assert.match(allText(warned), /outranks the bundled skill/)

  const failed = render('page', [
    { phase: 'failed', error: 'owner only' },
    { phase: 'failed', error: 'doctor offline' },
    0,
  ])
  assert.match(allText(failed), /Could not read REA diagnostics/)
  assert.match(allText(failed), /Retry/)

  const doctorFailed = render('page', [
    { phase: 'ready', data: statusData },
    { phase: 'failed', error: 'doctor offline' },
    0,
  ])
  assert.match(allText(doctorFailed), /Connected/)
  assert.match(allText(doctorFailed), /Could not read provider readiness/)
  assert.match(allText(doctorFailed), /doctor offline/)

  const summaryReady = render('summary', [
    { phase: 'ready', data: statusData },
    { phase: 'loading' },
    0,
  ])
  assert.match(allText(summaryReady), /REA 7\.2\.0 · 288 tools/)
  const summaryWarn = render('summary', [
    { phase: 'ready', data: { ...statusData, warnings: ['warning'] } },
    { phase: 'loading' },
    0,
  ])
  assert.match(allText(summaryWarn), /needs attention/)
})
