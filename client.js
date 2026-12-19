/**
 * Browser half of `@awesome-dsh-mods/dsh-rea`.
 *
 * Adds one read-only diagnostics card to the plugin's own Plugins page and
 * Host row page. It reports the pinned runtime, live MCP catalog summary,
 * bundled skill state, CLI invocation, warnings, and REA doctor results.
 * Every request goes to this plugin's same-origin, owner-only routes.
 */
window.__ModuleLoader__.load({
  id: '@awesome-dsh-mods/dsh-rea',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React

    const NS = 'dshRea'
    const PACKAGE_NAME = '@awesome-dsh-mods/dsh-rea'
    const ROUTE = '/__dsh-rea'
    const ROW_ID = 'dsh-rea'

    const EN = {
      cardTitle: 'REA for DeepSeek Harness',
      intro: 'REA (Reverse Engineer Anything) is connected through this plugin. All REA tools, guided workflows, and the reverse-engineer-anything skill come from the pinned rea-agents runtime installed with it.',
      loading: 'Checking the bundled REA runtime…',
      loadFailed: 'Could not read REA diagnostics.',
      retry: 'Retry',
      recheck: 'Recheck',
      checking: 'Checking…',
      statusReady: 'Connected',
      statusAttention: 'Needs attention',
      statusFailed: 'Unavailable',
      summaryChecking: 'REA · checking…',
      summaryReady: 'REA {version} · {tools} tools',
      summaryAttention: 'REA · needs attention',
      summaryFailed: 'REA · unavailable',
      toolsLabel: 'Tool catalog',
      toolsValue: '{count} tools',
      toolsUnavailable: 'Probe failed',
      promptsLabel: 'Guided workflows',
      promptsValue: '{count} commands',
      skillLabel: 'Workflow skill',
      skillValue: 'reverse-engineer-anything',
      skillRegistered: 'registered by this plugin',
      skillMissing: 'not registered',
      runtimeLabel: 'Runtime',
      runtimeValue: 'rea-agents {version} · Node {node}',
      mcpLabel: 'MCP tools in this DSH scope',
      mcpVisible: '{count} visible',
      mcpUnavailable: 'Tool registry unavailable',
      mcpOnDemand: '{count} visible (on-demand loader)',
      cliHint: 'DSH Plugin Manager owns setup and updates. The bundled CLI rejects setup, update, uninstall, and mcp add so it cannot conflict with this plugin.',
      posixLabel: 'POSIX shell',
      powershellLabel: 'PowerShell',
      warningsTitle: 'Warnings',
      providersTitle: 'Analysis providers',
      providersSummary: '{ready} of {total} ready',
      providersLoading: 'Checking REA providers…',
      providersFailed: 'Could not read provider readiness.',
      providerReady: 'Ready',
      providerMissing: 'Not configured',
      providerUnavailable: 'Unavailable',
      providerNotReady: 'Not ready',
      nextStep: 'Setup guidance',
      showWorkflows: 'Show {count} workflow commands',
      showCli: 'Show CLI commands',
      privacy: 'REA runs locally with your user permissions. Use it only on software you own or are authorized to analyze.',
      docsLink: 'REA documentation',
    }

    const ZH = {
      cardTitle: 'DeepSeek Harness 的 REA',
      intro: 'REA（Reverse Engineer Anything）已通过本插件接入。全部 REA 工具、引导式工作流和 reverse-engineer-anything 技能都来自随插件固定安装的 rea-agents 运行时。',
      loading: '正在检查内置 REA 运行时…',
      loadFailed: '无法读取 REA 诊断信息。',
      retry: '重试',
      recheck: '重新检查',
      checking: '检查中…',
      statusReady: '已连接',
      statusAttention: '需要注意',
      statusFailed: '不可用',
      summaryChecking: 'REA · 检查中…',
      summaryReady: 'REA {version} · {tools} 个工具',
      summaryAttention: 'REA · 需要注意',
      summaryFailed: 'REA · 不可用',
      toolsLabel: '工具目录',
      toolsValue: '{count} 个工具',
      toolsUnavailable: '探测失败',
      promptsLabel: '引导式工作流',
      promptsValue: '{count} 个命令',
      skillLabel: '工作流技能',
      skillValue: 'reverse-engineer-anything',
      skillRegistered: '已由本插件注册',
      skillMissing: '未注册',
      runtimeLabel: '运行时',
      runtimeValue: 'rea-agents {version} · Node {node}',
      mcpLabel: '当前 DSH 作用域中的 MCP 工具',
      mcpVisible: '可见 {count} 个',
      mcpUnavailable: '工具注册表不可用',
      mcpOnDemand: '可见 {count} 个（按需加载器）',
      cliHint: '安装与更新由 DSH 插件管理器负责。内置 CLI 会拒绝 setup、update、uninstall 和 mcp add，避免与插件冲突。',
      posixLabel: 'POSIX shell',
      powershellLabel: 'PowerShell',
      warningsTitle: '警告',
      providersTitle: '分析引擎',
      providersSummary: '{ready}/{total} 已就绪',
      providersLoading: '正在检查 REA 引擎…',
      providersFailed: '无法读取引擎就绪状态。',
      providerReady: '已就绪',
      providerMissing: '未配置',
      providerUnavailable: '不可用',
      providerNotReady: '未就绪',
      nextStep: '配置指引',
      showWorkflows: '展开 {count} 个工作流命令',
      showCli: '展开 CLI 命令',
      privacy: 'REA 以你的用户权限在本地运行。请仅分析你拥有或获授权分析的软件。',
      docsLink: 'REA 文档',
    }

    const CARD_CSS = `
.dsr-card { display: flex; flex-direction: column; gap: 12px; padding: 4px 0; color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.6; }
.dsr-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.dsr-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dsr-badge { display: inline-flex; align-items: center; gap: 5px; padding: 1px 8px; border-radius: 999px; border: 0.5px solid var(--dsw-alias-border-l4); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.6; }
.dsr-dot { width: 6px; height: 6px; border-radius: 999px; flex: 0 0 auto; background: var(--dsw-alias-label-tertiary); }
.dsr-dot-ok { background: var(--dsw-alias-state-success-primary); }
.dsr-dot-warn { background: var(--dsw-alias-state-warn-primary); }
.dsr-dot-err { background: var(--dsw-alias-state-error-primary); }
.dsr-intro { margin: 0; color: var(--dsw-alias-label-secondary); }
.dsr-link { color: var(--dsw-alias-link); text-decoration: underline; }
.dsr-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; }
.dsr-cell { min-width: 0; box-sizing: border-box; padding: 8px 10px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-3); display: flex; flex-direction: column; gap: 2px; }
.dsr-label { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.5; }
.dsr-value { margin: 0; color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.dsr-note { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.5; }
.dsr-section-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.dsr-section-title { margin: 0; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dsr-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.dsr-row { display: flex; align-items: flex-start; gap: 8px; min-width: 0; padding: 8px 10px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-md); }
.dsr-row-main { flex: 1; min-width: 0; }
.dsr-row-title { margin: 0; color: var(--dsw-alias-label-primary); font-weight: 600; overflow-wrap: anywhere; }
.dsr-row-detail { margin: 2px 0 0; color: var(--dsw-alias-label-secondary); font-size: 11px; overflow-wrap: anywhere; }
.dsr-warning { margin: 0; padding: 8px 10px; border-left: 2px solid var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.dsr-notice { margin: 0; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.dsr-notice-error { color: var(--dsw-alias-state-error-primary); }
.dsr-code { margin: 0; padding: 8px 10px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-primary); font-family: var(--dsw-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 11px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
.dsr-details { min-width: 0; }
.dsr-details > summary { cursor: pointer; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.5; width: fit-content; }
.dsr-details > summary:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
.dsr-details-body { display: flex; flex-direction: column; gap: 8px; margin-top: 6px; }
.dsr-command-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.dsr-command-list li { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; }
.dsr-command-name { font-family: var(--dsw-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); color: var(--dsw-alias-label-primary); }
.dsr-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.dsr-button { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; height: 28px; padding: 0 10px; border: none; border-radius: var(--dsw-radius-sm); font: inherit; font-size: 12px; line-height: 18px; cursor: pointer; color: var(--dsw-alias-label-primary); background: transparent; }
.dsr-button:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); }
.dsr-button:disabled { cursor: not-allowed; opacity: 0.4; }
.dsr-button-outline { box-shadow: inset 0 0 0 var(--dsh-hairline-width, 0.5px) var(--dsh-button-outline-color, var(--dsw-alias-border-l3)); }
@media (hover: hover) { .dsr-button-outline:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); } }
.dsr-footer { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.5; }
`

    function format(template, variables) {
      return String(template).replace(/\{(\w+)\}/g, (match, name) => (
        variables !== null && variables !== undefined && Object.prototype.hasOwnProperty.call(variables, name)
          ? String(variables[name])
          : match
      ))
    }

    function errorText(error) {
      if (typeof error === 'string') return error
      if (error !== null && typeof error === 'object' && typeof error.message === 'string') return error.message
      return ''
    }

    async function requestJson(path) {
      let response
      try {
        response = await fetch(`${ROUTE}${path}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        })
      } catch (error) {
        throw new Error(errorText(error) || 'Network request failed.')
      }
      let payload = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (!response.ok || payload === null || payload.ok !== true) {
        throw new Error(
          typeof payload?.error === 'string' && payload.error !== ''
            ? payload.error
            : `HTTP ${response.status}`,
        )
      }
      return payload
    }

    function stateLabelKey(state) {
      if (state === 'ready') return 'providerReady'
      if (state === 'missing') return 'providerMissing'
      if (state === 'unavailable') return 'providerUnavailable'
      return 'providerNotReady'
    }

    function stateDotClass(state) {
      if (state === 'ready') return 'dsr-dot dsr-dot-ok'
      if (state === 'missing') return 'dsr-dot dsr-dot-warn'
      return 'dsr-dot dsr-dot-err'
    }

    function providerView(provider) {
      const primary = Array.isArray(provider.checks) ? provider.checks[0] : undefined
      return {
        id: provider.id,
        name: provider.name,
        version: provider.version ?? null,
        state: provider.state,
        detail: typeof primary?.detail === 'string' ? primary.detail : null,
        remediation: typeof primary?.remediation === 'string' ? primary.remediation : null,
      }
    }

    function registerClient(ctx) {
      const t = (key, variables) => {
        let translated
        try {
          translated = ctx.locale.bind(NS)(key, variables)
        } catch {
          translated = undefined
        }
        if (typeof translated === 'string' && translated !== '' && translated !== key) {
          return format(translated, variables)
        }
        return format(EN[key] ?? key, variables)
      }

      ctx.effect(() => ctx.locale.register(NS, { en: EN, zh: ZH }), 'dsh-rea: locales')

      function ReaCard(props) {
        const view = props.view
        const [status, setStatus] = useState({ phase: 'loading' })
        const [doctor, setDoctor] = useState({ phase: 'loading' })
        const [generation, setGeneration] = useState(0)

        useEffect(() => {
          let live = true
          setStatus({ phase: 'loading' })
          setDoctor({ phase: 'loading' })

          void requestJson('/status').then(
            (payload) => {
              if (live) setStatus({ phase: 'ready', data: payload })
            },
            (error) => {
              if (live) setStatus({ phase: 'failed', error: errorText(error) })
            },
          )
          void requestJson('/doctor').then(
            (payload) => {
              if (live) setDoctor({ phase: 'ready', data: payload.doctor })
            },
            (error) => {
              if (live) setDoctor({ phase: 'failed', error: errorText(error) })
            },
          )

          return () => { live = false }
        }, [generation])

        const refresh = () => {
          setGeneration((value) => value + 1)
        }

        if (view === 'summary') {
          const style = { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' }
          if (status.phase === 'loading') {
            return h('span', { style }, t('summaryChecking'))
          }
          if (status.phase === 'failed') {
            return h('span', { style }, t('summaryFailed'))
          }
          const data = status.data
          const tools = data.mcp?.server?.ok ? data.mcp.server.toolCount : null
          const ready = data.runtime?.rea?.verified === true
            && data.skill?.providerRegistered === true
            && data.mcp?.server?.ok === true
            && (data.mcp?.registeredTools?.visibleCount ?? 0) > 0
            && (data.warnings?.length ?? 0) === 0
          if (ready) {
            return h(
              'span',
              { style },
              t('summaryReady', {
                version: data.runtime?.rea?.installedVersion ?? '?',
                tools: tools ?? '?',
              }),
            )
          }
          return h('span', { style }, t('summaryAttention'))
        }

        if (status.phase === 'loading') {
          return h(
            React.Fragment,
            null,
            h('style', { key: 'dsr-style' }, CARD_CSS),
            h('p', { className: 'dsr-note', 'aria-busy': 'true', role: 'status' }, t('loading')),
          )
        }

        if (status.phase === 'failed') {
          return h(
            React.Fragment,
            null,
            h('style', { key: 'dsr-style' }, CARD_CSS),
            h(
              'div',
              { className: 'dsr-card' },
              h('p', { className: 'dsr-notice dsr-notice-error', role: 'status' }, `${t('loadFailed')} ${status.error}`),
              h(
                'div',
                { className: 'dsr-actions' },
                h('button', {
                  type: 'button',
                  className: 'dsr-button dsr-button-outline',
                  onClick: refresh,
                }, t('retry')),
              ),
            ),
          )
        }

        const data = status.data
        const runtime = data.runtime ?? {}
        const server = data.mcp?.server ?? { ok: false }
        const registered = data.mcp?.registeredTools ?? {}
        const warnings = Array.isArray(data.warnings) ? data.warnings : []
        const skillOk = data.skill?.providerRegistered === true
        const serverOk = server.ok === true
        const connected = runtime.rea?.verified === true && skillOk && serverOk && (registered.visibleCount ?? 0) > 0
        const attention = !connected || warnings.length > 0
        const statusKey = !connected ? 'statusFailed' : attention ? 'statusAttention' : 'statusReady'
        const statusDot = !connected ? 'dsr-dot-err' : attention ? 'dsr-dot-warn' : 'dsr-dot-ok'
        const toolsCell = serverOk ? t('toolsValue', { count: server.toolCount }) : t('toolsUnavailable')
        const promptsCell = serverOk ? t('promptsValue', { count: server.promptCount }) : t('toolsUnavailable')
        const visibleCount = registered.available === true ? (registered.visibleCount ?? 0) : null
        const registeredCell = registered.available !== true
          ? t('mcpUnavailable')
          : registered.loaderRegistered === true
            ? t('mcpOnDemand', { count: visibleCount })
            : t('mcpVisible', { count: visibleCount })
        const runtimeCell = format(t('runtimeValue'), {
          version: runtime.rea?.installedVersion ?? runtime.rea?.expectedVersion ?? '?',
          node: runtime.node?.version ?? '?',
        })
        const cli = runtime.cli?.invocations ?? {}
        const workflows = Array.isArray(data.workflows) ? data.workflows : []
        const providers = doctor.phase === 'ready' && Array.isArray(doctor.data?.providers)
          ? doctor.data.providers.map(providerView)
          : []
        const readyProviders = providers.filter((provider) => provider.state === 'ready').length

        const providerSection = doctor.phase === 'loading'
          ? h('p', { className: 'dsr-note', 'aria-busy': 'true' }, t('providersLoading'))
          : doctor.phase === 'failed'
            ? h('p', { className: 'dsr-notice dsr-notice-error' }, t('providersFailed'), ' ', doctor.error)
            : h(
              React.Fragment,
              null,
              h(
                'ul',
                { className: 'dsr-list' },
                providers.map((provider) => h(
                  'li',
                  { key: provider.id, className: 'dsr-row' },
                  h('span', { className: stateDotClass(provider.state), 'aria-hidden': 'true' }),
                  h(
                    'div',
                    { className: 'dsr-row-main' },
                    h(
                      'p',
                      { className: 'dsr-row-title' },
                      `${provider.name}${provider.version ? ` ${provider.version}` : ''}`,
                    ),
                    h(
                      'p',
                      { className: 'dsr-row-detail' },
                      t(stateLabelKey(provider.state)),
                      provider.detail ? ` — ${provider.detail}` : '',
                    ),
                    provider.remediation !== null && provider.state !== 'ready'
                      ? h(
                        'details',
                        { className: 'dsr-details' },
                        h('summary', null, t('nextStep')),
                        h('p', { className: 'dsr-row-detail' }, provider.remediation),
                      )
                      : null,
                  ),
                )),
              ),
            )

        return h(
          React.Fragment,
          null,
          h('style', { key: 'dsr-style' }, CARD_CSS),
          h(
            'div',
            { className: 'dsr-card' },
            h(
              'div',
              { className: 'dsr-head' },
              h('h3', { className: 'dsr-title' }, t('cardTitle')),
              h(
                'span',
                { className: 'dsr-badge', role: 'status' },
                h('span', { className: `dsr-dot ${statusDot}`, 'aria-hidden': 'true' }),
                t(statusKey),
              ),
              h(
                'div',
                { className: 'dsr-actions' },
                h('button', {
                  type: 'button',
                  className: 'dsr-button dsr-button-outline',
                  disabled: doctor.phase === 'loading',
                  onClick: refresh,
                }, doctor.phase === 'loading' ? t('checking') : t('recheck')),
              ),
            ),
            h('p', { className: 'dsr-intro' }, t('intro')),
            h(
              'div',
              { className: 'dsr-grid' },
              h(
                'div',
                { className: 'dsr-cell' },
                h('p', { className: 'dsr-label' }, t('toolsLabel')),
                h('p', { className: 'dsr-value' }, toolsCell),
              ),
              h(
                'div',
                { className: 'dsr-cell' },
                h('p', { className: 'dsr-label' }, t('promptsLabel')),
                h('p', { className: 'dsr-value' }, promptsCell),
              ),
              h(
                'div',
                { className: 'dsr-cell' },
                h('p', { className: 'dsr-label' }, t('skillLabel')),
                h('p', { className: 'dsr-value' }, t('skillValue')),
                h('p', { className: 'dsr-note' }, skillOk ? t('skillRegistered') : t('skillMissing')),
              ),
              h(
                'div',
                { className: 'dsr-cell' },
                h('p', { className: 'dsr-label' }, t('mcpLabel')),
                h('p', { className: 'dsr-value' }, registeredCell),
              ),
              h(
                'div',
                { className: 'dsr-cell' },
                h('p', { className: 'dsr-label' }, t('runtimeLabel')),
                h('p', { className: 'dsr-value' }, runtimeCell),
              ),
            ),
            warnings.length === 0
              ? null
              : h(
                'section',
                { className: 'dsr-list', 'aria-label': t('warningsTitle') },
                h('h4', { className: 'dsr-section-title' }, t('warningsTitle')),
                warnings.map((warning, index) => h(
                  'p',
                  { key: `warning-${index}`, className: 'dsr-warning', role: 'status' },
                  warning,
                )),
              ),
            h(
              'section',
              { className: 'dsr-list', 'aria-label': t('providersTitle') },
              h(
                'div',
                { className: 'dsr-section-head' },
                h('h4', { className: 'dsr-section-title' }, t('providersTitle')),
                doctor.phase === 'ready'
                  ? h('span', { className: 'dsr-note' }, t('providersSummary', { ready: readyProviders, total: providers.length }))
                  : null,
              ),
              providerSection,
            ),
            workflows.length === 0
              ? null
              : h(
                'details',
                { className: 'dsr-details' },
                h('summary', null, t('showWorkflows', { count: workflows.length })),
                h(
                  'ul',
                  { className: 'dsr-command-list dsr-details-body' },
                  workflows.map((workflow) => h(
                    'li',
                    { key: workflow.command },
                    h('span', { className: 'dsr-command-name' }, workflow.command),
                    h('span', { className: 'dsr-note' }, workflow.title),
                  )),
                ),
              ),
            h(
              'details',
              { className: 'dsr-details' },
              h('summary', null, t('showCli')),
              h(
                'div',
                { className: 'dsr-details-body' },
                h('p', { className: 'dsr-label' }, t('posixLabel')),
                h('pre', { className: 'dsr-code' }, cli.posix ?? ''),
                h('p', { className: 'dsr-label' }, t('powershellLabel')),
                h('pre', { className: 'dsr-code' }, cli.powershell ?? ''),
                h('p', { className: 'dsr-note' }, t('cliHint')),
              ),
            ),
            h(
              'div',
              { className: 'dsr-footer' },
              h('span', null, t('privacy')),
              h('a', {
                className: 'dsr-link',
                href: 'https://rea.tools/',
                target: '_blank',
                rel: 'noopener noreferrer',
              }, t('docsLink')),
            ),
          ),
        )
      }

      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
        name: 'plugins.bundle.config',
        key: PACKAGE_NAME,
        inject: () => ({}),
      }, ReaCard))

      ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
        name: 'plugins.row.config',
        key: `${PACKAGE_NAME}#${ROW_ID}`,
        inject: () => ({}),
      }, ReaCard))
    }

    return {
      name: 'dsh-rea-client',
      inject: ['slots', 'locale'],
      apply: registerClient,
    }
  },
})
