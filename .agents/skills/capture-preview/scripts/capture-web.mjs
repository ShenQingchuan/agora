#!/usr/bin/env node
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

function parseArgs(argv) {
  const opts = {
    baseUrl: 'http://localhost:5173',
    routes: ['/'],
    names: null,
    width: 375,
    height: 812,
    scale: 2,
    theme: 'dark',
    login: false,
    wait: 1500,
    evalCode: null,
    outDir: process.cwd(),
    timeout: 30000,
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const next = () => argv[++i]
    if (arg === '--base-url') opts.baseUrl = next().replace(/\/+$/, '')
    else if (arg === '--routes')
      opts.routes = next()
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    else if (arg === '--names')
      opts.names = next()
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    else if (arg === '--width') opts.width = Number(next())
    else if (arg === '--height') opts.height = Number(next())
    else if (arg === '--scale') opts.scale = Number(next())
    else if (arg === '--theme') opts.theme = next()
    else if (arg === '--login') opts.login = true
    else if (arg === '--wait') opts.wait = Number(next())
    else if (arg === '--eval') opts.evalCode = next()
    else if (arg === '--out-dir') opts.outDir = next()
    else if (arg === '--timeout') opts.timeout = Number(next())
  }
  return opts
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 9249
      server.close(() => resolve(port))
    })
    server.on('error', reject)
  })
}

function routeToFileName(route, index) {
  const cleaned = route
    .replace(/^\//, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return `${String(index + 1).padStart(2, '0')}_${cleaned || 'home'}`
}

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean)
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin
  }
  throw new Error('No Chrome/Chromium binary found. Set CHROME_BIN to override.')
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  fs.mkdirSync(opts.outDir, { recursive: true })

  const chromeBin = findChromeBinary()
  const port = await findFreePort()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agora-preview-'))
  const chrome = spawn(
    chromeBin,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-proxy-server',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${tmpDir}`,
      `--remote-debugging-port=${port}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )

  const watchdog = setTimeout(() => {
    console.error(`[capture-web] Timed out after ${opts.timeout}ms`)
    chrome.kill('SIGKILL')
    process.exit(1)
  }, opts.timeout)

  try {
    let wsUrl = ''
    for (let i = 0; i < 40; i += 1) {
      try {
        const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json())
        const page = list.find((t) => t.type === 'page')
        if (page?.webSocketDebuggerUrl) {
          wsUrl = page.webSocketDebuggerUrl
          break
        }
      } catch {
        // retry until CDP starts
      }
      await new Promise((r) => setTimeout(r, 150))
    }
    if (!wsUrl) throw new Error('Chrome DevTools Protocol did not become ready')

    const ws = new WebSocket(wsUrl)
    await new Promise((res, rej) => {
      ws.onopen = res
      ws.onerror = rej
    })

    let seq = 0
    const pending = new Map()
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id)
        pending.delete(msg.id)
        if (msg.error) reject(new Error(msg.error.message))
        else resolve(msg.result)
      }
    }

    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++seq
        pending.set(id, { resolve, reject })
        ws.send(JSON.stringify({ id, method, params }))
      })

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width: opts.width,
      height: opts.height,
      deviceScaleFactor: opts.scale,
      mobile: opts.width <= 768,
    })
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: opts.theme }],
    })

    if (opts.login) {
      await send('Page.navigate', { url: `${opts.baseUrl}/login` })
      await new Promise((r) => setTimeout(r, 1200))
      await send('Runtime.evaluate', {
        expression: `(async () => {
          const r = await fetch("/api/auth/sign-in/email", {
            method: "POST",
            credentials: "include",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email: "preview@agora.local", password: "preview-password-123" }),
          });
          if (!r.ok) {
            await fetch("/api/auth/sign-up/email", {
              method: "POST",
              credentials: "include",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ name: "Preview", email: "preview@agora.local", password: "preview-password-123" }),
            });
          }
        })()`,
      })
      await new Promise((r) => setTimeout(r, 800))
    }

    const results = []
    for (let idx = 0; idx < opts.routes.length; idx += 1) {
      const route = opts.routes[idx]
      const targetUrl = route.startsWith('http')
        ? route
        : `${opts.baseUrl}${route.startsWith('/') ? '' : '/'}${route}`
      await send('Page.navigate', { url: targetUrl })
      await new Promise((r) => setTimeout(r, opts.wait))

      if (opts.evalCode && idx === opts.routes.length - 1) {
        await send('Runtime.evaluate', { expression: opts.evalCode })
        await new Promise((r) => setTimeout(r, 1000))
      }

      const metrics = await send('Runtime.evaluate', {
        returnByValue: true,
        expression: `({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, scrollH: document.documentElement.scrollHeight })`,
      })
      const shot = await send('Page.captureScreenshot', { format: 'png' })
      const baseName = opts.names?.[idx] || routeToFileName(route, idx)
      const outPath = path.resolve(opts.outDir, `${baseName}.png`)
      fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'))
      results.push({
        route,
        file: outPath,
        ...(metrics.result?.value ?? {}),
      })
    }

    ws.close()
    console.log(JSON.stringify({ ok: true, captures: results }, null, 2))
  } finally {
    clearTimeout(watchdog)
    chrome.kill('SIGKILL')
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    } catch {
      // ignore temp cleanup race
    }
    process.exit(0)
  }
}

main().catch((err) => {
  console.error('[capture-web] Failed:', err instanceof Error ? err.message : String(err))
  process.exit(1)
})
