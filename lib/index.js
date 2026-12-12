/**
 * dsh-open-workspace-folder —— host half.
 *
 * 一条路由：POST /open-workspace-folder/open  { path }
 * 把工作区目录交给桌面文件管理器。WSL 下走 wslpath -w + explorer.exe，
 * 所以点一下打开的是 **Windows 资源管理器**，不是（WSL 里多半没有的）Linux xdg-open。
 */
import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { release } from 'node:os'

export const name = 'open-workspace-folder'
export const inject = ['webServer']

const OPEN_PATH = '/open-workspace-folder/open'

/** WSL 判定：环境变量或内核版本标记，和 dsh-native-command 同一套判据。 */
function isWsl() {
  const env = process.env
  if (env.WSL_DISTRO_NAME || env.WSL_INTEROP) return true
  return String(release() ?? '').toLowerCase().includes('microsoft')
}

function isDirectory(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** 跑一次短命令，返回 stdout；失败/超时返回 undefined。 */
function capture(command, args, timeoutMs = 4000) {
  return new Promise((resolve) => {
    let settled = false
    const done = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    let child
    try {
      child = spawn(command, args, { stdio: ['ignore', 'pipe', 'ignore'] })
    } catch {
      done(undefined)
      return
    }
    let out = ''
    child.stdout?.on('data', (chunk) => {
      out += String(chunk)
    })
    child.on('error', () => done(undefined))
    child.on('exit', (code) => done(code === 0 ? out : undefined))
    setTimeout(() => {
      try {
        child.kill()
      } catch {}
      done(undefined)
    }, timeoutMs).unref?.()
  })
}

/**
 * 启动一个 GUI 进程并马上放掉。退出码不作为成功判据：
 * explorer.exe 即使把窗口交给了已有实例，也常常返回 1。
 */
function launch(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: false })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

/** WSL：把 Linux 路径换成 explorer.exe 能吃的 Windows 路径。 */
async function openOnWsl(path) {
  const converted = await capture('wslpath', ['-w', path])
  const windowsPath = (converted ?? '').replace(/[\r\n]+/g, '').trim()
  if (windowsPath !== '') {
    await launch('explorer.exe', [windowsPath])
    return 'explorer'
  }
  // wslpath 不在时的退路：wslu 的 wslview 自己会做路径换算。
  await launch('wslview', [path])
  return 'wslview'
}

async function openFolder(path) {
  if (process.platform === 'win32') {
    await launch('explorer.exe', [path])
    return 'explorer'
  }
  if (process.platform === 'darwin') {
    await launch('open', [path])
    return 'open'
  }
  if (isWsl()) return await openOnWsl(path)
  for (const [command, args] of [
    ['xdg-open', [path]],
    ['gio', ['open', path]],
    ['nautilus', [path]],
    ['dolphin', [path]],
    ['thunar', [path]],
  ]) {
    try {
      await launch(command, args)
      return command
    } catch {}
  }
  throw new Error('no file manager available')
}

function sendJson(response, status, body) {
  const text = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  response.end(text)
}

function readBody(request, limit = 8192) {
  return new Promise((resolve) => {
    let size = 0
    const chunks = []
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        resolve(undefined)
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', () => resolve(undefined))
  })
}

export function apply(ctx) {
  ctx.webServer.register({
    kind: 'exact',
    path: OPEN_PATH,
    handler: async (request, response) => {
      if (request.method !== 'POST') {
        sendJson(response, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      const text = await readBody(request)
      if (text === undefined) {
        sendJson(response, 413, { ok: false, error: 'payload-too-large' })
        return
      }
      let parsed
      try {
        parsed = JSON.parse(text)
      } catch {
        sendJson(response, 400, { ok: false, error: 'bad-json' })
        return
      }
      const path = typeof parsed?.path === 'string' ? parsed.path.trim() : ''
      if (path === '' || !path.startsWith('/')) {
        sendJson(response, 400, { ok: false, error: 'path-must-be-absolute' })
        return
      }
      if (!isDirectory(path)) {
        sendJson(response, 404, { ok: false, error: 'directory-not-found', path })
        return
      }
      try {
        const opened = await openFolder(path)
        sendJson(response, 200, { ok: true, opened, path })
      } catch (error) {
        sendJson(response, 502, {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
          path,
        })
      }
    },
  })
}
