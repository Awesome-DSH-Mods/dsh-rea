import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ReaMcpError,
  listReaPrompts,
  probeReaServer,
  promptResultText,
  renderReaPrompt,
  withReaMcpClient,
} from '../lib/mcp.js'
import {
  loadPromptCatalog,
  parsePromptInput,
  promptCommands,
  promptMetadataMatches,
} from '../lib/prompts.js'

test('the pinned REA server exposes the complete, unfiltered catalog', async () => {
  const probe = await probeReaServer()
  assert.deepEqual(probe.server, { name: 'rea', version: '7.2.0' })
  assert.equal(probe.tools.count, 288)
  assert.equal(new Set(probe.tools.names).size, 288)
  assert.ok(probe.tools.names.includes('binary_session'))
  assert.ok(probe.tools.names.includes('analyze_javascript_application'))
  assert.equal(probe.prompts.count, 6)
  assert.deepEqual(
    probe.prompts.names,
    [
      'investigate_feature',
      'compare_application_versions',
      'verify_reconstruction',
      'trace_crash',
      'audit_residual_unknowns',
      'prepare_bounded_process_capture',
    ],
  )
  assert.equal(probe.resources.templates.length, 1)
  assert.equal(probe.resources.templates[0].uriTemplate, 'rea://evidence/{evidence_id}')
  assert.equal(probe.capabilities.tools?.listChanged, true)
  assert.equal(probe.capabilities.prompts?.listChanged, true)
  assert.equal(probe.capabilities.resources?.listChanged, true)
  assert.ok(probe.instructionsLength > 500)
})

test('every REA tool definition carries a name, description, and input schema', async () => {
  const result = await withReaMcpClient(async (client) => client.listTools())
  for (const tool of result.tools) {
    assert.ok(typeof tool.name === 'string' && tool.name.length > 0, 'tool name')
    assert.ok(typeof tool.description === 'string' && tool.description.length > 0, `${tool.name} description`)
    assert.ok(tool.inputSchema !== null && typeof tool.inputSchema === 'object', `${tool.name} inputSchema`)
    assert.equal(tool.inputSchema.type, 'object', `${tool.name} input type`)
  }
})

test('generated prompt metadata matches the live pinned server', async () => {
  const live = await listReaPrompts()
  assert.equal(live.length, 6)
  assert.equal(promptMetadataMatches(live), true)
  assert.equal(loadPromptCatalog().reaVersion, '7.2.0')
  const commands = promptCommands()
  assert.deepEqual(
    commands.map((command) => command.command),
    [
      'rea-investigate-feature',
      'rea-compare-application-versions',
      'rea-verify-reconstruction',
      'rea-trace-crash',
      'rea-audit-residual-unknowns',
      'rea-prepare-bounded-process-capture',
    ],
  )
  for (const command of commands) {
    assert.match(command.command, /^[a-z][a-z0-9_-]*$/)
    assert.ok(command.usage.length > 0)
  }
})

test('all six guided prompts render through MCP prompts/get', async () => {
  const catalog = loadPromptCatalog().prompts
  for (const prompt of catalog) {
    const args = {}
    for (const argument of prompt.arguments) {
      if (argument.required) args[argument.name] = `fixture-${argument.name}`
    }
    const result = await renderReaPrompt(prompt.name, args)
    const text = promptResultText(result)
    assert.ok(text.length > 200, `${prompt.name} returned a short body`)
    assert.ok(
      text.includes(prompt.title) || text.toLowerCase().includes(prompt.name.replaceAll('_', ' ')),
      `${prompt.name} rendered the expected workflow`,
    )
    for (const [name, value] of Object.entries(args)) {
      assert.ok(text.includes(value), `${prompt.name} includes ${name}`)
    }
  }
})

test('a cancelled operation rejects without leaving a connection open', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    withReaMcpClient(async () => 'never', { signal: controller.signal }),
    (error) => error instanceof ReaMcpError && /cancelled/.test(error.message),
  )
  assert.equal(await withReaMcpClient(async () => 'after-cancel'), 'after-cancel')
})

test('prompt input parsing handles free text, positional values, and named options', () => {
  const commands = new Map(promptCommands().map((command) => [command.prompt, command]))

  const investigate = commands.get('investigate_feature')
  assert.deepEqual(
    parsePromptInput(investigate, 'offline search --target-path /tmp/app --provider-id ghidra'),
    { args: { feature: 'offline search', target_path: '/tmp/app', provider_id: 'ghidra' } },
  )
  assert.match(parsePromptInput(investigate, '').error, /Missing required argument/)

  const compare = commands.get('compare_application_versions')
  assert.deepEqual(
    parsePromptInput(compare, 'left.bin right.bin --left-manifest-id base'),
    { args: { left_target_path: 'left.bin', right_target_path: 'right.bin', left_manifest_id: 'base' } },
  )
  assert.deepEqual(
    parsePromptInput(compare, '--left-target-path "left app.bin" --right-target-path=right.bin'),
    { args: { left_target_path: 'left app.bin', right_target_path: 'right.bin' } },
  )
  assert.match(parsePromptInput(compare, 'only-left.bin').error, /Missing required argument/)

  const capture = commands.get('prepare_bounded_process_capture')
  assert.deepEqual(
    parsePromptInput(
      capture,
      '--behavior-question "why does it exit?" --executable ./app --working-directory /tmp/work',
    ),
    {
      args: {
        behavior_question: 'why does it exit?',
        executable: './app',
        working_directory: '/tmp/work',
      },
    },
  )

  assert.match(parsePromptInput(investigate, '--bogus value').error, /Unknown argument/)
  assert.match(parsePromptInput(investigate, '--feature one --feature two').error, /more than once/)
  assert.match(parsePromptInput(investigate, '"unterminated').error, /Unterminated quote/)
})

test('prompt result text flattens MCP message content', () => {
  assert.equal(
    promptResultText({ messages: [{ role: 'user', content: { type: 'text', text: 'hello' } }] }),
    'hello',
  )
  assert.equal(
    promptResultText({
      messages: [
        { role: 'user', content: { type: 'text', text: 'one' } },
        { role: 'assistant', content: { type: 'text', text: 'two' } },
      ],
    }),
    'one\n\n[assistant]\ntwo',
  )
  assert.throws(() => promptResultText({ messages: [] }), /empty prompt template/)
})
