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
