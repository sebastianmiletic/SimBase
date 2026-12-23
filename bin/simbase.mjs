#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process'
import net from 'node:net'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function isFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', () => resolve(false))
    server.once('listening', () => server.close(() => resolve(true)))
    server.listen({ port, host: '127.0.0.1', exclusive: true })
  })
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function stopPreviousPreview() {
  const pidFile = path.join(root, '.simbase-server.pid')
  if (fs.existsSync(pidFile)) {
    try {
      const pid = Number(fs.readFileSync(pidFile, 'utf8').trim())
      if (Number.isInteger(pid) && pid > 0) {
        try {
          const cmd = spawnSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' }).stdout || ''
          if (cmd.includes('backend/server.py') || cmd.includes('vite preview')) {
            console.log(`SimBase · stopping previous local server (PID ${pid})…`)
            try { process.kill(pid, 'SIGTERM') } catch {}
            for (let i = 0; i < 25; i++) {
              await sleep(100)
              try { process.kill(pid, 0) } catch { break }
            }
            try { process.kill(pid, 'SIGKILL') } catch {}
          }
        } catch {}
      }
    } catch {}
    try { fs.rmSync(pidFile, { force: true }) } catch {}
  }
  const lockDir = path.join(root, 'node_modules', '.vite', 'lock')
  if (!fs.existsSync(lockDir)) return
  for (const file of fs.readdirSync(lockDir)) {
    if (!file.endsWith('.json')) continue
    const lockPath = path.join(lockDir, file)
    try {
      const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
      if (lock.command !== 'preview' || path.resolve(lock.root || '') !== root) continue
      const pid = Number(lock.pid)
      if (!Number.isInteger(pid) || pid <= 0) continue
      let alive = true
      try {
        process.kill(pid, 0)
      } catch {
        alive = false
      }
      if (alive) {
        console.log(`SimBase · stopping previous preview (PID ${pid})…`)
        try {
          process.kill(pid, 'SIGTERM')
        } catch {}
        for (let i = 0; i < 30; i++) {
          await sleep(100)
          try {
            process.kill(pid, 0)
          } catch {
            alive = false
            break
          }
        }
        if (alive) {
          try {
            process.kill(pid, 'SIGKILL')
          } catch {}
          await sleep(150)
        }
      }
      if (fs.existsSync(lockPath)) fs.rmSync(lockPath, { force: true })
    } catch {}
  }
}

async function findPort(start) {
  for (let p = start; p < start + 40; p++) {
    if (await isFree(p)) return p
  }
  throw new Error('No free localhost port found near 4173.')
}

function openBrowser(url) {
  if (process.env.SIMBASE_NO_OPEN === '1') return
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open'
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url]
  const child = spawn(command, args, { stdio: 'ignore', detached: true })
  child.on('error', () => {})
  child.unref()
}

console.log('\nSimBase · building the current workbench…')
const build = spawnSync('npm', ['run', 'build', '--silent'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', env: process.env })
if (build.status !== 0) {
  if (build.stdout) process.stderr.write(build.stdout)
  if (build.stderr) process.stderr.write(build.stderr)
  process.exit(build.status ?? 1)
}

await stopPreviousPreview()
const port = await findPort(Number(process.env.SIMBASE_PORT || 4173))
const url = `http://localhost:${port}/`
const backend = path.join(root, 'backend', 'server.py')
const agentDir = path.join(root, 'vendor', 'topology-agent')
const agentPython = process.platform === 'win32'
  ? path.join(agentDir, '.venv', 'Scripts', 'python.exe')
  : path.join(agentDir, '.venv', 'bin', 'python')
const useBackend = process.env.SIMBASE_STATIC !== '1' && fs.existsSync(backend) && fs.existsSync(agentPython)
const pidFile = path.join(root, '.simbase-server.pid')
let server
if (useBackend) {
  console.log('SimBase · starting Topology Agent 3D backend…')
  server = spawn(agentPython, [backend, '--host', '127.0.0.1', '--port', String(port), '--dist', path.join(root, 'dist')], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  })
  try { fs.writeFileSync(pidFile, String(server.pid)) } catch {}
} else {
  console.log('SimBase · Topology Agent backend not installed — serving static UI only.')
  console.log('SimBase · run `npm run setup:agent` once to enable real 3D generative design.')
  server = spawn('npm', ['run', 'preview', '--silent', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--bypass-lock'], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  })
}

let opened = false
const openTimer = setTimeout(() => {
  openBrowser(url)
  opened = true
}, 900)

server.on('exit', (code) => {
  clearTimeout(openTimer)
  try { if (fs.existsSync(pidFile) && Number(fs.readFileSync(pidFile, 'utf8').trim()) === server.pid) fs.rmSync(pidFile, { force: true }) } catch {}
  process.exit(code ?? 0)
})
server.on('error', (error) => {
  console.error('Could not start SimBase:', error.message)
  process.exit(1)
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!opened) clearTimeout(openTimer)
    server.kill(signal)
  })
}

setTimeout(() => {
  if (!opened) {
    console.log(`\nSimBase is running at ${url}\nPress Ctrl+C to stop.\n`)
  }
}, 1200)
