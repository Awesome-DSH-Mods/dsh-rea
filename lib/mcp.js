/**
 * Read-only MCP probes against the bundled REA server.
 *
 * DSH's MCP client owns the model-facing connection. This helper is only for
 * plugin-owned surfaces that the MCP client does not expose: prompt template
 * rendering, diagnostics, and tests. It speaks the public MCP protocol to the
 * same pinned launcher and never imports REA internals.
 */

import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { PLUGIN_ROOT, PLUGIN_VERSION, MCP_LAUNCHER, childEnvironment } from './runtime.js'

export class ReaMcpError extends Error {
  constructor(message, options) {
    super(message, options)
    this.name = 'ReaMcpError'
  }
}

function tail(text, limit = 1800) {
  return text.length <= limit ? text : text.slice(-limit)
}

function errorMessage(cause) {
  if (cause instanceof Error) return cause.message
  return String(cause)
}

/**
 * Open one bounded stdio connection to the bundled REA server, run an
 * operation, and always close the child.
 *
 * @template T
 * @param {(client: Client) => Promise<T>} operation
 * @param {{ signal?: AbortSignal, timeoutMs?: number }} [options]
 * @returns {Promise<T>}
 */
export async function withReaMcpClient(operation, options = {}) {
  const timeoutMs = options.timeoutMs ?? 30_000
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [MCP_LAUNCHER],
    cwd: PLUGIN_ROOT,
    env: childEnvironment(),
    stderr: 'pipe',
    maxBufferSize: 32 * 1024 * 1024,
  })

  let stderr = ''
  transport.stderr?.on('data', (chunk) => {
    stderr = tail(stderr + String(chunk))
  })

  const client = new Client(
    { name: 'dsh-rea', version: PLUGIN_VERSION },
    { listMaxPages: 0 },
  )

  let timedOut = false
  let cancelled = false
  let timer
  let stopping = false
  const stopTransport = () => {
    if (stopping) return
    stopping = true
    void Promise.resolve()
      .then(() => transport.close())
      .catch(() => {})
  }
  const onAbort = () => {
    cancelled = true
    stopTransport()
  }

  if (options.signal?.aborted) {
    throw new ReaMcpError('The REA operation was cancelled.')
  }
  options.signal?.addEventListener('abort', onAbort, { once: true })
  timer = setTimeout(() => {
    timedOut = true
    stopTransport()
  }, timeoutMs)

  try {
    await client.connect(transport)
    if (cancelled) throw new ReaMcpError('The REA operation was cancelled.')
    if (timedOut) throw new ReaMcpError(`The REA server did not respond within ${timeoutMs} ms.`)
    return await operation(client)
  } catch (cause) {
    if (cancelled) throw new ReaMcpError('The REA operation was cancelled.')
    if (timedOut) {
      throw new ReaMcpError(
        `The REA server did not respond within ${timeoutMs} ms.${stderr ? ` Recent server output: ${stderr}` : ''}`,
        { cause },
      )
    }
    const detail = errorMessage(cause)
    const suffix = stderr && !detail.includes(stderr) ? ` Recent server output: ${stderr}` : ''
    throw new ReaMcpError(`${detail}${suffix}`, { cause })
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
    try {
      await client.close()
    } catch {
      stopTransport()
    }
    stopTransport()
  }
}

/** Probe the public MCP identity, capabilities, and complete catalogs. */
export async function probeReaServer(options = {}) {
  return withReaMcpClient(async (client) => {
    const [tools, prompts, resourceTemplates, resources] = await Promise.all([
      client.listTools(),
      client.listPrompts(),
      client.listResourceTemplates(),
      client.listResources(),
    ])
    const version = client.getServerVersion()
    return {
      server: version === undefined ? null : { name: version.name, version: version.version },
      protocolVersion: client.getNegotiatedProtocolVersion() ?? null,
      protocolEra: client.getProtocolEra() ?? null,
      capabilities: client.getServerCapabilities() ?? {},
      instructionsLength: client.getInstructions()?.length ?? 0,
      tools: {
        count: tools.tools.length,
        names: tools.tools.map((tool) => tool.name),
      },
      prompts: {
        count: prompts.prompts.length,
        names: prompts.prompts.map((prompt) => prompt.name),
      },
      resources: {
        count: resources.resources.length,
        templates: resourceTemplates.resourceTemplates.map((template) => ({
          name: template.name,
          uriTemplate: template.uriTemplate,
          title: template.title ?? null,
          description: template.description ?? null,
          mimeType: template.mimeType ?? null,
        })),
      },
    }
  }, options)
}

/** List the REA server's prompt templates for command metadata generation. */
export async function listReaPrompts(options = {}) {
  return withReaMcpClient(async (client) => {
    const result = await client.listPrompts()
    return result.prompts.map((prompt) => ({
      name: prompt.name,
      title: prompt.title ?? prompt.name,
      description: prompt.description ?? '',
      arguments: (prompt.arguments ?? []).map((argument) => ({
        name: argument.name,
        description: argument.description ?? '',
        required: argument.required === true,
      })),
    }))
  }, options)
}

/** Render one prompt template through the public MCP `prompts/get` method. */
export async function renderReaPrompt(name, args, options = {}) {
  return withReaMcpClient(
    (client) => client.getPrompt({ name, arguments: args }),
    { timeoutMs: 20_000, signal: options.signal },
  )
}

/** Flatten a `GetPromptResult` into one model-facing user message text. */
export function promptResultText(result) {
  const messages = Array.isArray(result?.messages) ? result.messages : []
  const parts = []
  for (const message of messages) {
    const content = message?.content
    let text = ''
    if (content && content.type === 'text' && typeof content.text === 'string') {
      text = content.text
    } else if (Array.isArray(content)) {
      text = content
        .map((block) => {
          if (block && block.type === 'text' && typeof block.text === 'string') return block.text
          return JSON.stringify(block)
        })
        .join('\n')
    } else if (typeof content === 'string') {
      text = content
    } else if (content !== undefined) {
      text = JSON.stringify(content)
    }
    if (text === '') continue
    const role = message?.role
    parts.push(role && role !== 'user' ? `[${role}]\n${text}` : text)
  }
  const joined = parts.join('\n\n').trim()
  if (joined === '') {
    throw new ReaMcpError('REA returned an empty prompt template result.')
  }
  return joined
}
