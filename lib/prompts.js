/**
 * DSH-native commands for REA's MCP prompt templates.
 *
 * `dsh-mcp-client` deliberately does not expose MCP prompt templates, so this
 * adapter provides the missing user-selection surface. Metadata is generated
 * from the pinned REA server at release time; each invocation renders the
 * live template through MCP `prompts/get` and submits it to the current agent.
 */

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { promptResultText, renderReaPrompt } from './mcp.js'

const CATALOG_URL = new URL('./prompts.generated.json', import.meta.url)
let cachedCatalog

export function loadPromptCatalog() {
  if (cachedCatalog === undefined) {
    cachedCatalog = JSON.parse(readFileSync(CATALOG_URL, 'utf8'))
  }
  return cachedCatalog
}

export function commandNameFor(promptName) {
  return `rea-${promptName.replaceAll('_', '-')}`
}

export function kebabArgumentName(name) {
  return name.replaceAll('_', '-')
}

function snakeArgumentName(name) {
  return name.replaceAll('-', '_')
}

export function usageForPrompt(prompt) {
  const parts = []
  for (const argument of prompt.arguments) {
    const placeholder = `<${kebabArgumentName(argument.name)}>`
    parts.push(argument.required ? placeholder : `[--${kebabArgumentName(argument.name)} ${placeholder}]`)
  }
  return parts.join(' ')
}

/** Command descriptors derived from the generated prompt catalog. */
export function promptCommands() {
  return loadPromptCatalog().prompts.map((prompt) => ({
    command: commandNameFor(prompt.name),
    prompt: prompt.name,
    title: prompt.title,
    description: prompt.description || prompt.title,
    arguments: prompt.arguments,
    usage: usageForPrompt(prompt),
  }))
}

function tokenize(rawInput) {
  const tokens = []
  let current = ''
  let quote = null
  let started = false
  const push = () => {
    if (started) tokens.push(current)
    current = ''
    started = false
  }
  for (let index = 0; index < rawInput.length; index += 1) {
    const char = rawInput[index]
    if (quote !== null) {
      if (char === quote) {
        quote = null
        continue
      }
      if (char === '\\' && quote === '"' && index + 1 < rawInput.length) {
        index += 1
        current += rawInput[index]
        started = true
        continue
      }
      current += char
      started = true
      continue
    }
    if (char === "'" || char === '"') {
      quote = char
      started = true
      continue
    }
    if (char === '\\' && index + 1 < rawInput.length) {
      index += 1
      current += rawInput[index]
      started = true
      continue
    }
    if (/\s/.test(char)) {
      push()
      continue
    }
    current += char
    started = true
  }
  if (quote !== null) throw new Error('Unterminated quote in command input.')
  push()
  return tokens
}

function usageHelp(command) {
  const lines = [`Usage: /${command.command} ${command.usage}`]
  if (command.arguments.length > 0) {
    lines.push('Arguments:')
    for (const argument of command.arguments) {
      const flag = `--${kebabArgumentName(argument.name)}`
      const requirement = argument.required ? 'required' : 'optional'
      lines.push(`- ${flag} <value> (${requirement})${argument.description ? `: ${argument.description}` : ''}`)
    }
  }
  return lines.join('\n')
}

/**
 * Parse command input into REA prompt arguments. A prompt with exactly one
 * required argument accepts that argument as free text; other prompts accept
 * positional values in declaration order or `--argument-name value`.
 */
export function parsePromptInput(command, rawInput) {
  let tokens
  try {
    tokens = tokenize(rawInput)
  } catch (cause) {
    return { error: cause instanceof Error ? cause.message : String(cause) }
  }

  const byKebab = new Map(command.arguments.map((argument) => [kebabArgumentName(argument.name), argument]))
  const provided = new Map()
  const bare = []
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token.startsWith('--') && token.length > 2) {
      const equals = token.indexOf('=')
      const flag = equals === -1 ? token.slice(2) : token.slice(2, equals)
      const argument = byKebab.get(flag)
      if (argument === undefined) return { error: `Unknown argument --${flag}.` }
      if (provided.has(argument.name)) return { error: `Argument --${flag} was provided more than once.` }
      let value
      if (equals !== -1) {
        value = token.slice(equals + 1)
      } else {
        if (index + 1 >= tokens.length) return { error: `Argument --${flag} needs a value.` }
        index += 1
        value = tokens[index]
      }
      provided.set(argument.name, value)
    } else {
      bare.push(token)
    }
  }

  const required = command.arguments.filter((argument) => argument.required)
  if (bare.length > 0) {
    if (required.length === 1) {
      if (provided.has(required[0].name)) {
        return { error: `Unexpected positional input "${bare.join(' ')}" because --${kebabArgumentName(required[0].name)} is already provided.` }
      }
      provided.set(required[0].name, bare.join(' '))
    } else if (required.length > 1) {
      const names = required.filter((argument) => !provided.has(argument.name))
      if (bare.length > names.length) {
        return { error: `Unexpected positional input "${bare.slice(names.length).join(' ')}". Quote multi-word values or pass them as --name value.` }
      }
      for (let index = 0; index < bare.length; index += 1) {
        provided.set(names[index].name, bare[index])
      }
    } else {
      return { error: `Unexpected positional input "${bare.join(' ')}".` }
    }
  }

  const args = {}
  for (const argument of command.arguments) {
    if (!provided.has(argument.name)) continue
    const value = provided.get(argument.name)
    if (typeof value !== 'string' || value.trim() === '') {
      return { error: `Argument --${kebabArgumentName(argument.name)} must not be empty.` }
    }
    args[argument.name] = value
  }
  const missing = required.filter((argument) => !(argument.name in args))
  if (missing.length > 0) {
    return {
      error: `Missing required ${missing.length === 1 ? 'argument' : 'arguments'}: ${missing
        .map((argument) => `--${kebabArgumentName(argument.name)}`)
        .join(', ')}.`,
    }
  }
  return { args }
}

/**
 * Register one DSH command per REA guided prompt, plus `/rea-doctor`.
 * Registrations are owned by the injected commands scope.
 *
 * @param {any} commandCtx - Cordis context with the `commands` service.
 * @param {{ registerDoctor?: (commands: any) => void }} [options]
 */
export function registerPromptCommands(commandCtx, options = {}) {
  for (const command of promptCommands()) {
    commandCtx.commands.register({
      name: command.command,
      description: command.description,
      input: { hint: command.usage },
      handler: async ({ agent, rawInput, signal }) => {
        const parsed = parsePromptInput(command, rawInput)
        if (parsed.error !== undefined) {
          return { kind: 'error', text: `${parsed.error}\n${usageHelp(command)}` }
        }
        try {
          const result = await renderReaPrompt(command.prompt, parsed.args, { signal })
          const text = promptResultText(result)
          agent.steer({
            id: randomUUID(),
            role: 'user',
            content: [{ type: 'text', text }],
            source: { kind: 'user' },
          })
          return {
            kind: 'success',
            text: `Sent the REA “${command.title}” guided prompt to the agent.`,
          }
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : String(cause)
          return { kind: 'error', text: `REA workflow “${command.title}” could not be rendered: ${message}` }
        }
      },
    })
  }
  options.registerDoctor?.(commandCtx.commands)
}

/** Validate generated metadata against a live prompt list (used by tests). */
export function promptMetadataMatches(livePrompts) {
  const generated = loadPromptCatalog().prompts
  const normalize = (prompts) => JSON.stringify(
    prompts.map((prompt) => ({
      name: prompt.name,
      title: prompt.title,
      description: prompt.description,
      arguments: prompt.arguments.map((argument) => ({
        name: argument.name,
        description: argument.description,
        required: argument.required === true,
      })),
    })),
  )
  return normalize(generated) === normalize(livePrompts)
}

export { snakeArgumentName, usageHelp }
