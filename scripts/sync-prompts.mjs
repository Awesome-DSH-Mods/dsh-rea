/**
 * Generate `lib/prompts.generated.json` from the pinned REA MCP server.
 *
 *   node scripts/sync-prompts.mjs          write the generated metadata
 *   node scripts/sync-prompts.mjs --check  fail when the committed copy drifts
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { listReaPrompts } from '../lib/mcp.js'
import { EXPECTED_REA_VERSION } from '../lib/runtime.js'

const target = fileURLToPath(new URL('../lib/prompts.generated.json', import.meta.url))
const check = process.argv.includes('--check')
const prompts = await listReaPrompts()
const document = {
  reaVersion: EXPECTED_REA_VERSION,
  prompts,
}
const serialized = `${JSON.stringify(document, null, 2)}\n`

if (check) {
  let current = ''
  try {
    current = readFileSync(target, 'utf8')
  } catch {
    // Report the missing file as drift below.
  }
  if (current !== serialized) {
    process.stderr.write(
      `lib/prompts.generated.json is out of date for rea-agents@${EXPECTED_REA_VERSION}; run scripts/sync-prompts.mjs.\n`,
    )
    process.exitCode = 1
  } else {
    process.stdout.write(`Prompt metadata matches rea-agents@${EXPECTED_REA_VERSION} (${prompts.length} prompts).\n`)
  }
} else {
  writeFileSync(target, serialized)
  process.stdout.write(`Wrote ${prompts.length} prompt definitions for rea-agents@${EXPECTED_REA_VERSION}.\n`)
}
