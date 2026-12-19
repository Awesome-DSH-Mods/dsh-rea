import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { REA_SKILL_DIR, SKILL_NAME, verifyReaInstallation } from '../lib/runtime.js'
import {
  buildSkillPreface,
  createReaSkillProvider,
  readReaSkillDocument,
} from '../lib/skill.js'

test('the bundled REA skill and every relative reference are present', async () => {
  verifyReaInstallation()
  const document = await readReaSkillDocument()
  assert.equal(document.name, SKILL_NAME)
  assert.match(document.description, /Reverse engineer/)
  assert.match(document.body, /^# REA/)
  const references = (document.body.match(/references\/[A-Za-z0-9_.-]+\.md/g) ?? [])
  assert.ok(references.length > 0)
  for (const reference of new Set(references)) {
    const content = await readFile(join(REA_SKILL_DIR, reference), 'utf8')
    assert.ok(content.length > 200, `${reference} has content`)
  }
  const files = await readdir(join(REA_SKILL_DIR, 'references'))
  assert.equal(files.filter((file) => file.endsWith('.md')).length, 9)
})

test('the skill provider serves the upstream body with DSH integration guidance', async () => {
  const warnings = []
  const provider = createReaSkillProvider({ logger: { warn: (message) => warnings.push(message) } })
  assert.equal(provider.name, 'dsh-rea')
  const candidates = await provider.list({})
  assert.equal(candidates.length, 1)
  const candidate = candidates[0]
  assert.equal(candidate.name, 'reverse-engineer-anything')
  assert.equal(candidate.source, 'bundled')
  assert.equal(candidate.provider, 'dsh-rea')
  assert.equal(candidate.rank, 600)
  assert.deepEqual(candidate.invocation, { modelInvocable: true, userInvocable: true })
  assert.equal(candidate.resourceBase.kind, 'directory')
  assert.ok(candidate.path.endsWith('SKILL.md'))

  const definition = await provider.get(candidate, {})
  assert.equal(definition.name, 'reverse-engineer-anything')
  assert.equal(definition.provider, 'dsh-rea')
  assert.match(definition.content, /^## DeepSeek Harness integration/)
  assert.match(definition.content, /rea-agents@7\.2\.0/)
  assert.match(definition.content, /mcp__rea__load_tools/)
  assert.match(definition.content, /Do not run `rea setup`/)
  assert.match(definition.content, /ELECTRON_RUN_AS_NODE=1/)
  assert.match(definition.content, /## Connect only when needed/)
  assert.equal(warnings.length, 0)
})

test('the skill preface shows exact runtime-quoted CLI invocations', () => {
  const preface = buildSkillPreface()
  assert.match(preface, /POSIX shell: ELECTRON_RUN_AS_NODE=1 '/)
  assert.match(preface, /PowerShell: \$env:ELECTRON_RUN_AS_NODE='1'; & '/)
  assert.match(preface, /\/rea-doctor/)
})
