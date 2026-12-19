/**
 * Repository and package hygiene checks that do not require installing DSH.
 */

import { spawnSync } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const require = (condition, message) => {
  if (!condition) failures.push(message)
}

const manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
require(manifest.name === '@awesome-dsh-mods/dsh-rea', 'package.json name must be @awesome-dsh-mods/dsh-rea')
require(typeof manifest.version === 'string' && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version), 'package.json must have a SemVer version')
require(manifest.type === 'module', 'package.json must declare type: module')
require(manifest.exports?.['.'] === './index.js', 'exports "." must target ./index.js')
require(manifest.exports?.['./client'] === './client.js', 'exports "./client" must target ./client.js')
require(manifest.exports?.['./icon'] === './icon.svg', 'exports "./icon" must target ./icon.svg')
require(manifest.exports?.['./locale/*.json'] === './locale/*.json', 'exports must include locale JSON files')
require(manifest.exports?.['./package.json'] === './package.json', 'exports must include package.json')
require(manifest.dsh?.bundle?.patch === './cordis.patch.yml', 'dsh.bundle.patch must name cordis.patch.yml')
require(manifest.dsh?.client?.platform === 'web', 'dsh.client.platform must be web')
require(manifest.dsh?.client?.immediately === true, 'dsh.client.immediately must be true')
require(Array.isArray(manifest.dsh?.client?.inject) && manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'), 'dsh.client.inject must include the locale service')
require(manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-plugin-manager'), 'dsh.client.inject must include the plugin manager UI')
require(manifest.engines?.dsh === '^0.3.0-rc.4', 'engines.dsh must target the verified ^0.3.0-rc.4 line')
require(manifest.engines?.node === '^24.22.3 || >=26.13.1', 'engines.node must match the supported DSH runtime line')
require(manifest.dependencies?.['rea-agents'] === '7.2.0', 'dependencies must pin rea-agents to 7.2.0')
require(manifest.dependencies?.['@modelcontextprotocol/client'] === '2.4.0', 'dependencies must pin the MCP client SDK to 2.4.0')
require(manifest.peerDependencies === undefined, 'package.json must not declare peer dependencies on DSH packages')

const listedFiles = manifest.files ?? []
for (const expected of [
  'index.js', 'client.js', 'cordis.patch.yml', 'bin', 'lib', 'locale/*.json',
  'icon.svg', 'README.md', 'LICENSE', 'NOTICE',
]) {
  require(listedFiles.includes(expected), `files must include ${expected}`)
}

for (const [file, minimum] of [
  ['index.js', 1], ['client.js', 1], ['cordis.patch.yml', 1], ['icon.svg', 1],
  ['README.md', 200], ['LICENSE', 200], ['NOTICE', 100],
  ['bin/mcp.mjs', 1], ['bin/rea.mjs', 1], ['lib/runtime.js', 1], ['lib/mcp.js', 1],
  ['lib/skill.js', 1], ['lib/prompts.js', 1], ['lib/doctor.js', 1],
  ['lib/prompts.generated.json', 1], ['locale/en.json', 1], ['locale/zh.json', 1],
]) {
  const info = await stat(resolve(root, file))
  require(info.isFile() && info.size >= minimum, `${file} must be a non-empty file`)
}

const patch = await readFile(resolve(root, 'cordis.patch.yml'), 'utf8')
require(patch.includes('id: dsh-rea\n') && patch.includes("name: '@awesome-dsh-mods/dsh-rea'"), 'cordis.patch.yml must insert the dsh-rea Host row')
require(patch.includes('id: dsh-rea-mcp\n') && patch.includes("name: '@deepseek-ai/dsh-mcp-client'"), 'cordis.patch.yml must insert the dsh-rea-mcp MCP row')
require(patch.includes('serverName: rea\n'), 'MCP row must use serverName rea')
require(patch.includes('toolLoading: on-demand\n'), 'MCP row must default to on-demand loading')
require(patch.includes('toolCallTimeoutMs: 450000\n'), 'MCP row must carry REA\'s recommended call timeout')
require(patch.includes('failOnStartupError: false\n'), 'MCP row must not fail the Host on startup error')
require(!/\bnpx\b/.test(patch), 'cordis.patch.yml must not use npx')
require(!/\/(?:home|Users|root)\//.test(patch), 'cordis.patch.yml must not embed a machine-specific path')

const icon = await readFile(resolve(root, 'icon.svg'), 'utf8')
require(/^<svg\b/.test(icon.trim()), 'icon.svg must be standalone SVG')
require(/width="36" height="36" viewBox="0 0 36 36"/.test(icon), 'icon.svg must use the 36x36 plugin icon geometry')
require(Buffer.byteLength(icon) < 256 * 1024, 'icon.svg must stay under 256 KiB')
require(!/<script\b|on\w+=|foreignObject|<style\b|<text\b|<image\b/i.test(icon), 'icon.svg must not contain scripts, handlers, text, foreignObject, images, or styles')

for (const localeFile of ['en.json', 'zh.json']) {
  const locale = JSON.parse(await readFile(resolve(root, 'locale', localeFile), 'utf8'))
  require(typeof locale.meta?.title === 'string' && locale.meta.title.length > 0, `locale/${localeFile} meta.title is required`)
  require(typeof locale.meta?.description === 'string' && locale.meta.description.length > 40, `locale/${localeFile} meta.description is required`)
  require(!JSON.stringify(locale).includes('template'), `locale/${localeFile} must not keep template copy`)
  require(!JSON.stringify(locale).includes('Todo'), `locale/${localeFile} must not keep placeholder copy`)
}

async function walk(directory) {
  const found = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      found.push(...await walk(full))
    } else if (entry.isFile() && /\.(?:m?js)$/.test(entry.name)) {
      found.push(full)
    }
  }
  return found
}

for (const file of await walk(root)) {
  const relative = file.slice(root.length + 1)
  const syntax = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  require(syntax.status === 0, `${relative} failed syntax check: ${syntax.stderr.trim()}`)
}

const runtime = await readFile(resolve(root, 'lib/runtime.js'), 'utf8')
const host = await readFile(resolve(root, 'index.js'), 'utf8')
for (const [name, text] of [['index.js', host], ['lib/runtime.js', runtime]]) {
  require(!/from\s+['"]@deepseek-ai\//.test(text), `${name} must not import Harness packages; use ctx services`)
  require(!/\brequire\(/.test(text), `${name} must not require host modules`)
}

const client = await readFile(resolve(root, 'client.js'), 'utf8')
require(!/#[0-9a-fA-F]{3,8}\b/.test(client), 'client.js must not hard-code hex colors')
require(!/\brgba?\s*\(|\bhsla?\s*\(/.test(client), 'client.js must not hard-code rgb/hsl colors')
require(!/document\.body|document\.head|document\.createElement/.test(client), 'client.js must not write DOM outside React slots')
require(!/require\(['"](?!react['"])/.test(client), 'client.js may only require React from the module table')
require(!/from\s+['"]@deepseek-ai\/|import\s+.*@deepseek-ai\//.test(client), 'client.js must not import Harness Client packages')
require(client.includes("name: 'plugins.bundle.config'") && client.includes('key: PACKAGE_NAME'), 'client.js must register the bundle config card')
require(client.includes("name: 'plugins.row.config'") && client.includes('`${PACKAGE_NAME}#${ROW_ID}`'), 'client.js must register the row config card')
require(client.includes("id: '@awesome-dsh-mods/dsh-rea'"), 'client.js module id must equal the package name')

const generated = JSON.parse(await readFile(resolve(root, 'lib', 'prompts.generated.json'), 'utf8'))
require(generated.reaVersion === '7.2.0', 'generated prompt metadata must be for rea-agents 7.2.0')
require(Array.isArray(generated.prompts) && generated.prompts.length === 6, 'generated prompt metadata must contain six prompts')

const en = evaluateDictionary(client, 'EN')
const zh = evaluateDictionary(client, 'ZH')
require(JSON.stringify(Object.keys(en)) === JSON.stringify(Object.keys(zh)), 'EN and ZH client dictionaries must have the same keys')

const usedKeys = new Set()
for (const match of client.matchAll(/(?<![A-Za-z0-9_$])t\('([A-Za-z0-9_.-]+)'/g)) usedKeys.add(match[1])
for (const dynamicKey of ['providerReady', 'providerMissing', 'providerUnavailable', 'providerNotReady', 'statusReady', 'statusAttention', 'statusFailed']) {
  usedKeys.add(dynamicKey)
}
for (const key of usedKeys) {
  require(Object.hasOwn(en, key), `static client key ${key} is missing from the English dictionary`)
  require(Object.hasOwn(zh, key), `static client key ${key} is missing from the Chinese dictionary`)
}
for (const key of Object.keys(en)) {
  require(usedKeys.has(key), `client dictionary key ${key} is not used`)
}

if (failures.length > 0) {
  console.error(`check failed:\n- ${failures.join('\n- ')}`)
  process.exitCode = 1
} else {
  console.log(`check passed: ${Object.keys(en).length} UI strings, ${usedKeys.size} keys checked`)
}

function evaluateDictionary(source, binding) {
  const start = source.indexOf(`const ${binding} = {`)
  if (start < 0) throw new Error(`missing dictionary ${binding}`)
  const end = source.indexOf('\n    }\n', start)
  if (end < 0) throw new Error(`unterminated dictionary ${binding}`)
  const objectSource = source.slice(start + `const ${binding} = `.length, end + 6)
  return Function(`"use strict"; return (${objectSource})`)()
}
