/**
 * dsh-open-workspace-folder —— browser half.
 *
 * 左侧栏「工作区」分组行（文件夹标题那一行）右侧加上 📂：
 * 点它在系统文件管理器里打开这个工作区的目录（WSL 下是 Windows 资源管理器）。
 *
 * 为什么是 DOM 注入而不是 slot：
 *   ui-workspace 的工作区分组行（ProjectRowItem）只渲染写死的「…」菜单和「＋新会话」，
 *   slot 注册表里只有 `sidebar.workspaces.session.row.action`（会话行），
 *   没有任何 workspace 行级别的 action slot。所以这里用一个常驻的隐形组件
 *   （挂在 sidebar.footer.action 上）去把按钮插进 `[data-row-key^="workspace:"]`
 *   那一行的动作条里，目录来自 useWorkspaces 的 workspaceId → path 映射。
 *
 * 真正的打开动作在 host：POST /open-workspace-folder/open { path }。
 */
window.__ModuleLoader__.load({
  id: 'dsh-open-workspace-folder',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const h = React.createElement

    const name = 'open-workspace-folder'
    const inject = ['slots']
    const OPEN_PATH = '/open-workspace-folder/open'
    const ROW_PREFIX = 'workspace:'
    const BUTTON_ATTR = 'data-owf-open'
    const STYLE_ID = 'dsh-open-workspace-folder-style'

    const FOLDER_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5a2 2 0 0 1 2-2h3.6a2 2 0 0 1 1.6.8l.9 1.2H19a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>'

    /** 行内动作条的基线样式；显隐交给注入的 CSS，跟原生按钮一样悬停才出现。 */
    const BUTTON_STYLE = {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: '22px',
      height: '22px',
      padding: '0',
      border: '0',
      borderRadius: '6px',
      background: 'transparent',
      color: 'inherit',
      font: 'inherit',
      cursor: 'pointer',
      opacity: '0',
      transition: 'opacity .12s ease, background .12s ease',
    }

    const CSS = [
      `[data-row-key^="${ROW_PREFIX}"]:hover [${BUTTON_ATTR}],`,
      `[data-row-key^="${ROW_PREFIX}"]:focus-within [${BUTTON_ATTR}],`,
      `[${BUTTON_ATTR}]:focus-visible { opacity: .72 !important; }`,
      `[${BUTTON_ATTR}]:hover { opacity: 1 !important; background: rgba(127,127,127,.16) !important; }`,
      `[${BUTTON_ATTR}][data-owf-busy="1"] { opacity: .3 !important; cursor: progress; }`,
      `[${BUTTON_ATTR}][data-owf-failed="1"] { color: #d93025 !important; opacity: 1 !important; }`,
    ].join('\n')

    /** 把目录交给宿主打开。 */
    async function openFolder(path) {
      const response = await fetch(OPEN_PATH, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || body.ok !== true) {
        throw new Error(body.error ?? `HTTP ${response.status}`)
      }
      return body
    }

    function ensureStyle() {
      if (document.getElementById(STYLE_ID) !== null) return
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      document.head.appendChild(style)
    }

    /** 工作区分组行右侧的动作条：行内最后一个含按钮的 span。 */
    function actionStripOf(row) {
      const last = row.lastElementChild
      if (last === null || last.tagName !== 'SPAN') return undefined
      return last.querySelector('button') === null ? undefined : last
    }

    function makeButton() {
      const button = document.createElement('button')
      button.type = 'button'
      button.setAttribute(BUTTON_ATTR, '')
      button.setAttribute('aria-label', '在文件管理器中打开工作区文件夹')
      Object.assign(button.style, BUTTON_STYLE)
      button.innerHTML = FOLDER_SVG
      button.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        const path = button.dataset.owfPath
        if (path === undefined || button.dataset.owfBusy === '1') return
        button.dataset.owfBusy = '1'
        delete button.dataset.owfFailed
        button.title = `正在打开…\n${path}`
        openFolder(path).then(() => {
          delete button.dataset.owfBusy
          button.title = `在文件管理器中打开\n${path}`
        }, (error) => {
          delete button.dataset.owfBusy
          button.dataset.owfFailed = '1'
          button.title = `打开失败：${error instanceof Error ? error.message : String(error)}\n${path}`
        })
      })
      return button
    }

    /** 把 id → 目录 的映射同步到每一行工作区标题上。 */
    function syncRows(paths) {
      const rows = document.querySelectorAll(`[data-row-key^="${ROW_PREFIX}"]`)
      for (const row of rows) {
        const workspaceId = (row.getAttribute('data-row-key') ?? '').slice(ROW_PREFIX.length)
        const path = paths.get(workspaceId)
        if (path === undefined || path === '') continue
        const strip = actionStripOf(row)
        if (strip === undefined) continue
        const existing = strip.querySelector(`[${BUTTON_ATTR}]`)
        if (existing !== null) {
          existing.dataset.owfPath = path
          if (existing.dataset.owfBusy !== '1') existing.title = `在文件管理器中打开\n${path}`
          continue
        }
        const button = makeButton()
        button.dataset.owfPath = path
        button.title = `在文件管理器中打开\n${path}`
        strip.insertBefore(button, strip.firstChild)
      }
    }

    /** 隐形组件：只负责把工作区行按钮挂在 DOM 上，本身不渲染任何东西。 */
    function WorkspaceRowInjector(props) {
      const { useWorkspaces } = props
      const signature = useWorkspaces((state) => (state.items ?? [])
        .map((item) => `${item.workspaceId}\u0000${item.path}`)
        .join('\u0001'))

      React.useEffect(() => {
        const paths = new Map()
        for (const entry of signature === '' ? [] : signature.split('\u0001')) {
          const parts = entry.split('\u0000')
          if (parts[0] !== undefined && parts[1] !== undefined) paths.set(parts[0], parts[1])
        }
        ensureStyle()
        // rAF 优先；没有 rAF 的环境（部分无头/内嵌宿主）退到 16ms 定时器。
        const raf = typeof window.requestAnimationFrame === 'function'
          ? (fn) => window.requestAnimationFrame(fn)
          : (fn) => window.setTimeout(fn, 16)
        const cancel = typeof window.cancelAnimationFrame === 'function'
          ? (id) => window.cancelAnimationFrame(id)
          : (id) => window.clearTimeout(id)
        let frame = 0
        const flush = () => {
          frame = 0
          syncRows(paths)
        }
        const schedule = () => {
          if (frame !== 0) return
          frame = raf(flush)
        }
        flush()
        const observer = new MutationObserver(schedule)
        observer.observe(document.body, { childList: true, subtree: true })
        return () => {
          observer.disconnect()
          if (frame !== 0) cancel(frame)
          for (const button of document.querySelectorAll(`[${BUTTON_ATTR}]`)) button.remove()
        }
      }, [signature])

      return null
    }

    function apply(ctx) {
      ctx.inject(['layout'], (layout) => {
        layout.slots.inject('sidebar.footer.action', () => layout.slots.register({
          name: 'sidebar.footer.action',
          id: 'open-workspace-folder-injector',
          order: 80,
        }, WorkspaceRowInjector))
      })
    }

    exports.apply = apply
    exports.inject = inject
    exports.name = name
    return module.exports
  },
})
