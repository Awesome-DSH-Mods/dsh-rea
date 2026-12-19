/**
 * Registers REA's own `reverse-engineer-anything` skill as a bundled DSH
 * skill provider. The skill body and every reference file stay in the pinned
 * rea-agents package, so no copy can drift from the runtime.
 */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  REA_SKILL_DIR,
  SKILL_NAME,
  SKILL_PROVIDER_NAME,
  EXPECTED_REA_VERSION,
  cliInvocations,
  skillResourceBase,
} from './runtime.js'

const SKILL_PATH = join(REA_SKILL_DIR, 'SKILL.md')
const BUNDLED_SKILL_RANK = 600

function unquoteScalar(value) {
  const trimmed = value.trim()
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replaceAll("''", "'")
  }
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed)
    } catch {
      return trimmed.slice(1, -1)
    }
  }
  return trimmed
}

function parseFrontmatter(raw) {
  const normalized = raw.replaceAll('\r\n', '\n')
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized)
  if (match === null) throw new Error('SKILL.md has no YAML frontmatter delimiters.')
  const lines = match[1].split('\n')
  const values = new Map()
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (line.startsWith(' ') || line.startsWith('\t') || line.trim() === '' || line.startsWith('#')) continue
    const colon = line.indexOf(':')
    if (colon <= 0) continue
    const key = line.slice(0, colon).trim()
    let value = line.slice(colon + 1).trim()
    if (value === '|' || value === '|-' || value === '>' || value === '>-') {
      const folded = value.startsWith('>')
      const collected = []
      while (index + 1 < lines.length) {
        const next = lines[index + 1]
        if (next.trim() !== '' && !/^[ \t]/.test(next)) break
        if (next.trim() === '') {
          collected.push('')
        } else {
          collected.push(next.replace(/^[ \t]+/, ''))
        }
        index += 1
      }
      while (collected.length > 0 && collected.at(-1) === '') collected.pop()
      value = folded ? collected.join(' ').replace(/\s+/g, ' ').trim() : collected.join('\n')
    } else {
      value = unquoteScalar(value)
    }
    values.set(key, value)
  }
  const name = values.get('name')
  const description = values.get('description')
  if (typeof name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error('SKILL.md frontmatter has no valid kebab-case name.')
  }
  if (typeof description !== 'string' || description.trim() === '') {
    throw new Error('SKILL.md frontmatter has no description.')
  }
  const body = normalized.slice(match[0].length).trim()
  if (body === '') throw new Error('SKILL.md has an empty body.')
  return { name, description, body }
}

/** Read and validate the upstream skill document straight from the package. */
export async function readReaSkillDocument(options = {}) {
  const raw = await readFile(SKILL_PATH, { encoding: 'utf8', signal: options.signal })
  const parsed = parseFrontmatter(raw)
  if (parsed.name !== SKILL_NAME) {
    throw new Error(`Unexpected REA skill name "${parsed.name}"; expected "${SKILL_NAME}".`)
  }
  return { ...parsed, path: SKILL_PATH }
}

/**
 * DSH-specific instructions prepended at load time. The upstream skill stays
 * untouched on disk; this note redirects the setup/update advice that assumes
 * REA owns its own registration, and exposes the bundled CLI's exact path.
 */
export function buildSkillPreface() {
  const cli = cliInvocations()
  return [
    '## DeepSeek Harness integration',
    '',
    `This REA installation is owned by the DeepSeek Harness plugin \`@awesome-dsh-mods/dsh-rea\` and runs the pinned \`rea-agents@${EXPECTED_REA_VERSION}\` runtime.`,
    'The REA MCP server is already registered as server `rea`; its tools are named `mcp__rea__<tool>`.',
    'When tools are loaded on demand, call `mcp__rea__load_tools` to load the definitions you need before calling them.',
    '',
    'Do not run `rea setup`, `rea uninstall`, `rea update`, or `npx rea-agents@... setup` to connect, update, or repair this installation.',
    'DSH Plugin Manager owns the plugin and its pinned REA runtime. Where the upstream instructions below mention setup, updates, or registration repair, use `/rea-doctor`, the REA card in Plugins → Installed plugins, or DSH Plugin Manager instead.',
    'The plugin also exposes REA\'s guided workflow prompts as `/rea-*` slash commands.',
    '',
    'For CLI-only work, use the bundled REA CLI exactly as follows instead of a global `rea` or `npx`:',
    `- POSIX shell: ${cli.posix} <arguments>`,
    `- PowerShell: ${cli.powershell} <arguments>`,
    '',
    '---',
    '',
  ].join('\n')
}

/**
 * Create the provider passed to `ctx.skills.registerProvider`.
 * @param {{ logger?: { warn?: (message: string) => void } }} [options]
 */
export function createReaSkillProvider(options = {}) {
  const logger = options.logger
  let lastWarning = null
  const warnOnce = (message) => {
    if (lastWarning === message) return
    lastWarning = message
    logger?.warn?.(`dsh-rea skill: ${message}`)
  }

  return {
    name: SKILL_PROVIDER_NAME,
    async list(lookupOptions) {
      try {
        const document = await readReaSkillDocument({ signal: lookupOptions?.signal })
        return [
          {
            name: document.name,
            description: document.description,
            path: document.path,
            invocation: { modelInvocable: true, userInvocable: true },
            provider: SKILL_PROVIDER_NAME,
            source: 'bundled',
            rank: BUNDLED_SKILL_RANK,
            resourceBase: skillResourceBase(),
            locator: document.path,
          },
        ]
      } catch (cause) {
        if (lookupOptions?.signal?.aborted) throw cause
        warnOnce(`cannot list ${SKILL_NAME}: ${cause instanceof Error ? cause.message : String(cause)}`)
        return []
      }
    },
    async get(candidate, lookupOptions) {
      const document = await readReaSkillDocument({ signal: lookupOptions?.signal })
      const { rank: _rank, locator: _locator, ...summary } = candidate
      return {
        ...summary,
        path: document.path,
        content: `${buildSkillPreface()}${document.body}`,
      }
    },
  }
}
