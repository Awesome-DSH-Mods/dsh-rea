/**
 * Host half of `@awesome-dsh-mods/dsh-rea`.
 *
 * Registers REA's bundled workflow skill, its guided prompt workflows as DSH
 * commands, a small runtime/CLI guidance section, and owner-only diagnostics
 * used by the Web card and `/rea-doctor`. The model-facing MCP connection is
 * the independent `dsh-rea-mcp` row in `cordis.patch.yml`; if this optional
 * Host adapter is unavailable, REA tools can still connect.
 */

import { createReaSkillProvider } from './lib/skill.js'
import {
  DIAGNOSTICS_ROUTE,
  SKILL_NAME,
  SKILL_PROVIDER_NAME,
  PLUGIN_NAME,
  findShadowingSkillCopies,
  runtimeFacts,
  shellCommandForPlatform,
} from './lib/runtime.js'
import { probeReaServer } from './lib/mcp.js'
import { promptCommands, registerPromptCommands } from './lib/prompts.js'
import { formatDoctorReport, runReaDoctor } from './lib/doctor.js'

/** Stable Cordis plugin name. */
export const name = 'dsh-rea'

const PROMPT_SECTION_ORDER = 3200
const STATUS_PROBE_TIMEOUT_MS = 15_000
const DOCTOR_TIMEOUT_MS = 30_000

function errorText(cause) {
  return cause instanceof Error ? cause.message : String(cause)
}

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload)
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Content-Length', String(Buffer.byteLength(body)))
  response.end(body)
}

function inspectRegisteredReaTools(ctx) {
  try {
    const tools = ctx.get('tools')
    if (tools === undefined || typeof tools.getAll !== 'function') {
      return { available: false }
    }
    const definitions = tools.getAll()
    const names = definitions
      .map((definition) => definition?.name)
      .filter((entry) => typeof entry === 'string' && entry.startsWith('mcp__rea__'))
    return {
      available: true,
      visibleCount: names.length,
      loaderRegistered: names.includes('mcp__rea__load_tools'),
    }
  } catch (cause) {
    return { available: false, error: errorText(cause) }
  }
}

async function collectStatus(ctx, state) {
  const runtime = runtimeFacts()
  const registeredTools = inspectRegisteredReaTools(ctx)
  const warnings = []

  if (runtime.rea.error !== undefined) warnings.push(runtime.rea.error)

  const shadowingCopies = findShadowingSkillCopies()
  if (shadowingCopies.length > 0) {
    warnings.push(
      `A user-level copy of ${SKILL_NAME} outranks the bundled skill: ${shadowingCopies.join(', ')}. Remove that copy if you want the skill to stay synchronized with the bundled REA runtime.`,
    )
  }

  let server
  try {
    const probe = await probeReaServer({ timeoutMs: STATUS_PROBE_TIMEOUT_MS })
    server = {
      ok: true,
      identity: probe.server,
      protocolVersion: probe.protocolVersion,
      protocolEra: probe.protocolEra,
      instructionsLength: probe.instructionsLength,
      toolCount: probe.tools.count,
      promptCount: probe.prompts.count,
      resourceCount: probe.resources.count,
      resourceTemplateCount: probe.resources.templates.length,
    }
  } catch (cause) {
    const message = errorText(cause)
    server = { ok: false, error: message }
    warnings.push(`The bundled REA MCP server did not answer its diagnostic probe: ${message}`)
  }

  if (
    registeredTools.available === true
    && registeredTools.visibleCount === 0
    && server.ok
  ) {
    warnings.push(
      'The bundled REA server responds, but DSH exposes no mcp__rea__ tools. Check that the dsh-rea-mcp row is enabled and that no other MCP registration also uses serverName "rea" (for example a native `rea setup --client dsh` entry).',
    )
  }

  return {
    runtime,
    skill: {
      name: SKILL_NAME,
      provider: SKILL_PROVIDER_NAME,
      providerRegistered: state.skillProviderRegistered === true,
      shadowingCopies,
    },
    mcp: {
      serverName: 'rea',
      registeredTools,
      server,
    },
    workflows: promptCommands().map((command) => ({
      command: `/${command.command}`,
      title: command.title,
    })),
    warnings,
  }
}

function createDiagnosticsHandler(ctx, state) {
  return async function handleDiagnostics(request, response, peer) {
    try {
      if (peer === undefined || peer.principal?.kind !== 'owner') {
        sendJson(response, 403, {
          ok: false,
          error: 'Only the owner of this DSH instance can read REA diagnostics.',
        })
        return
      }
      if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET')
        sendJson(response, 405, { ok: false, error: 'Method not allowed.' })
        return
      }

      const url = new URL(request.url ?? '/', 'http://localhost')
      if (url.pathname === `${DIAGNOSTICS_ROUTE}/status`) {
        const status = await collectStatus(ctx, state)
        sendJson(response, 200, { ok: true, ...status })
        return
      }
      if (url.pathname === `${DIAGNOSTICS_ROUTE}/doctor`) {
        try {
          const doctor = await runReaDoctor({ timeoutMs: DOCTOR_TIMEOUT_MS })
          sendJson(response, 200, { ok: true, doctor })
        } catch (cause) {
          sendJson(response, 200, { ok: false, error: errorText(cause) })
        }
        return
      }
      sendJson(response, 404, { ok: false, error: 'Unknown REA diagnostics endpoint.' })
    } catch (cause) {
      ctx.logger?.warn?.(`dsh-rea diagnostics failed: ${errorText(cause)}`)
      sendJson(response, 500, { ok: false, error: errorText(cause) })
    }
  }
}

function registerReaDoctorCommand(commands) {
  commands.register({
    name: 'rea-doctor',
    description: 'Check the bundled REA runtime, skill, and analysis provider readiness.',
    handler: async ({ signal }) => {
      try {
        const report = await runReaDoctor({ timeoutMs: DOCTOR_TIMEOUT_MS, signal })
        return { kind: 'success', text: formatDoctorReport(report) }
      } catch (cause) {
        return { kind: 'error', text: `REA doctor failed: ${errorText(cause)}` }
      }
    },
  })
}

/**
 * Mount the plugin.
 * @param {any} ctx - Cordis plugin context.
 */
export function apply(ctx) {
  const state = { skillProviderRegistered: false }
  const logger = ctx.logger

  // All optional seams are mounted through `ctx.inject` so the Host row still
  // activates in compositions that omit commands, skills, or the Web server.
  ctx.inject(['skills'], (skillCtx) => {
    skillCtx.effect(() => {
      const dispose = skillCtx.skills.registerProvider(() => createReaSkillProvider({ logger }))
      state.skillProviderRegistered = true
      return () => {
        state.skillProviderRegistered = false
        dispose()
      }
    }, 'dsh-rea: bundled reverse-engineer-anything skill')
  })

  ctx.inject(['systemPrompt'], (promptCtx) => {
    const command = shellCommandForPlatform()
    promptCtx.systemPrompt.section({
      name: 'plugin:dsh-rea',
      order: PROMPT_SECTION_ORDER,
      interpolate: false,
      text: [
        `REA is installed through the DSH plugin ${PLUGIN_NAME}. Its MCP tools use the mcp__rea__* namespace; when on-demand loading is active, call mcp__rea__load_tools to load the definitions you need.`,
        `Run the bundled REA CLI as: ${command} <arguments>.`,
        'Do not run rea setup, rea update, rea uninstall, or npx rea-agents setup/update for this installation; DSH Plugin Manager and /rea-doctor own it.',
        'Load the reverse-engineer-anything skill before an REA investigation.',
      ].join(' '),
      retirement: 'The REA plugin guidance no longer applies.',
    })
  })

  ctx.inject(['commands'], (commandCtx) => {
    registerPromptCommands(commandCtx, { registerDoctor: registerReaDoctorCommand })
  })

  ctx.inject(['webServer'], (webCtx) => {
    const handler = createDiagnosticsHandler(ctx, state)
    webCtx.effect(
      () => webCtx.webServer.register({
        kind: 'prefix',
        path: DIAGNOSTICS_ROUTE,
        auth: 'required',
        handler,
      }),
      'dsh-rea: owner-only diagnostics routes',
    )
  })
}
