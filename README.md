# REA for DeepSeek Harness

One DeepSeek Harness plugin ships the complete [REA: Reverse Engineer
Anything](https://github.com/morluto/rea) stack on a pinned
`rea-agents@7.2.0` runtime:

- **all 288 REA MCP tools** as `mcp__rea__<tool>`, with the full catalog kept
  intact and loaded on demand by DSH’s own MCP client;
- **all six guided REA workflows** as native `/rea-*` slash commands;
- the **`reverse-engineer-anything` skill** and all of its reference files,
  with a short DeepSeek Harness integration note;
- the **full bundled REA CLI** for analysis, Evidence, Agent Environment, and
  configuration commands;
- **provider readiness through REA’s own doctor**, surfaced in a card on the
  plugin page and through `/rea-doctor`.

REA is installed as an exact dependency of this bundle. The plugin never runs
`npx`, never downloads code at MCP startup, and never copies skills into
`~/.agents/skills`.

## Install

From GitHub:

```sh
dsh plugin --profile <profile> add github:Awesome-DSH-Mods/dsh-rea
```

Or open **Plugins → Add plugin** and enter
`https://github.com/Awesome-DSH-Mods/dsh-rea`. Restart DSH after installation
if the plugin manager asks you to. No build step or native build approval is
required for the plugin itself.

The pinned REA package and its optional dependencies are fetched during plugin
installation (about 210 MB unpacked in the profile). DSH asks for explicit
approval before running REA's native optional `frida` install script
(`frida@17.31.1` with this pin). Approve it to complete the full stack,
including Frida-backed dynamic instrumentation; DSH never runs that script
without approval.

## What you get

### Tools

Open a chat and ask the agent to use REA. The MCP row is named `rea`, so every
tool has the stable name `mcp__rea__<tool>`, matching the bundled skill and
upstream documentation.

DSH starts the row with `toolLoading: on-demand`. Every tool remains in the
server’s full catalog; the model sees the catalog and calls
`mcp__rea__load_tools` to bring the definitions it needs into context. No
proxy, meta-tool gateway, or tool-family filter sits in front of REA.

### Skill

The skill provider reads `reverse-engineer-anything` directly from the
installed `rea-agents` package, so its body and nine reference files always
match the pinned runtime. The skill is available to the model and user-invocable
as `/reverse-engineer-anything`.

If a user-level skill with the same name exists under
`~/.dsh/skills`, `~/.agents/skills`, or the configured `DSH_HOME` /
`DSH_AGENTS_HOME` equivalents, DSH gives that copy precedence over bundled
skills. The REA diagnostics card detects this and reports the paths; remove
the stale copy if you want the bundled version.

### Guided workflows

DSH’s MCP client does not expose MCP prompt templates, so the plugin adapts
REA’s six prompt templates to native slash commands:

| Command | REA prompt |
|---|---|
| `/rea-investigate-feature` | `investigate_feature` |
| `/rea-compare-application-versions` | `compare_application_versions` |
| `/rea-verify-reconstruction` | `verify_reconstruction` |
| `/rea-trace-crash` | `trace_crash` |
| `/rea-audit-residual-unknowns` | `audit_residual_unknowns` |
| `/rea-prepare-bounded-process-capture` | `prepare_bounded_process_capture` |

Each command accepts the prompt’s arguments and renders the exact template
from the bundled server through MCP `prompts/get` before submitting it to the
current agent. Required arguments can be passed positionally; every argument
also accepts `--argument-name value`. A single-required-argument workflow
accepts free text. Run a command without arguments to see its usage and
argument descriptions in the error response.

### Bundled CLI

The skill and runtime guidance show the exact CLI invocation for POSIX shells
and PowerShell. It uses DSH’s own Node runtime and the bundled REA entry, so
neither a global `rea` binary nor `npx` is needed.

Installation maintenance belongs to DSH. The bundled CLI therefore refuses
`rea setup`, `rea update`, `rea uninstall`, and `rea mcp add`, with a message
explaining that DSH Plugin Manager owns the installation. The `--help` forms
of those commands still work. Every analysis, Evidence, Agent Environment,
configuration, doctor, and MCP-server command passes through unchanged.

Provider paths remain owned by REA. Use environment variables in DSH’s launch
environment (or DSH home `.env`), or save them in REA’s own configuration:

```sh
rea config --set GHIDRA_INSTALL_DIR=/absolute/path/to/ghidra_12.2_PUBLIC
```

Use the bundled CLI invocation in place of the `rea` shown above. Changes to
provider settings reach the MCP server after the connection is restarted
(restart DSH).

### Provider diagnostics

Open **Plugins → Installed plugins → REA reverse engineering** (or the
`dsh-rea` row’s page) to see:

- pinned REA version, Node runtime, and CLI commands;
- live MCP server identity, catalog tool count, prompt count, and resource
  template count;
- whether the bundled skill provider is registered and whether any user copy
  shadows it;
- readiness for Ghidra, Hopper, IDA, JADX, and Kuna, using REA’s own
  `doctor --json` checks and remediation text.

`/rea-doctor` returns the provider readiness report directly in the chat UI
without creating a model message. The `Recheck` button refreshes both the
status and provider reports.

External analysis engines are **not bundled** and are not installed by this
plugin. They are separate software with their own licenses and versions; REA
itself deliberately leaves them to the operator. Ghidra and JADX each need a
compatible JDK, Hopper/IDA may require commercial licenses, and dynamic
instrumentation may need optional Frida support. Follow the remediation shown
by the provider card or `rea doctor`.

## Requirements and boundaries

- DeepSeek Harness `^0.3.0-rc.4` (the version line this release was built and
  verified against).
- Node.js `^24.22.3` or `>=26.13.1` through DSH’s runtime. On Desktop the
  launchers run the Electron executable as Node with
  `ELECTRON_RUN_AS_NODE=1`.
- REA analyzes local paths on the machine running the DSH Host. It does not
  forward analysis into a separate remote execution host.
- REA, its provider helper processes, and engine tools run with your user
  permissions outside DSH’s tool sandbox. DSH tool approvals still apply to
  model calls, but they do not sandbox the REA server process. Use REA only on
  software you own or are authorized to inspect, and review the upstream
  [DISCLAIMER](https://github.com/morluto/rea/blob/main/DISCLAIMER.md) and
  [security policy](https://github.com/morluto/rea/blob/main/SECURITY.md).
- Provider-native dynamic analysis can be slow. The MCP row gives each tool
  call 450 seconds, matching REA’s own recommendation for its longest provider
  startup, and allows 120 seconds for the initial connection.
- If you previously ran `rea setup --client dsh`, remove that REA entry from
  `$DSH_HOME/cordis.patch.yml` (the row with `id: rea-mcp` and
  `serverName: rea`) before using this plugin. Two REA servers with the same
  DSH server name conflict. This plugin never edits your profile or home
  configuration files to remove it.

## Configuration overrides

The bundle inserts two rows: `dsh-rea` (the Host adapter) and `dsh-rea-mcp`
(the official `@deepseek-ai/dsh-mcp-client` row). To change MCP client
settings, override `dsh-rea-mcp` in your profile’s `cordis.patch.yml` and
restate every field from the bundle row, including the launcher path
expression. For example, switching to eager tool loading is possible there;
the default remains on-demand because the complete catalog is large.

## Development and verification

From the repository checkout:

```sh
npm install --ignore-scripts   # local development copy
npm test                       # unit, protocol, and package checks
npm run check                  # manifest, metadata, syntax, and hygiene
node scripts/sync-prompts.mjs --check
```

The tests exercise the real pinned REA MCP server over stdio: all 288 tool
definitions, all six prompt templates, the retained-Evidence resource
template, prompt rendering, the bundled skill and its reference files, the
CLI maintenance guards, doctor output, and the browser card's rendering
states. No analysis engine is required for the core test suite. The `test/`
and `scripts/` directories stay in the GitHub checkout and are not part of the
packed plugin.

## License and attribution

MIT for this plugin. REA is MIT-licensed by its authors and is used through
the official `rea-agents` npm package. See [NOTICE](NOTICE) and [LICENSE](LICENSE).
REA and the REA runtime’s third-party dependencies retain their own licenses
and notices inside the installed dependency.
