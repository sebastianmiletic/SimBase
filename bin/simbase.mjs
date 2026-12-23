#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function isFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', () => resolve(false))
    server.once('listening', () => server.close(() => resolve(true)))
    server.listen(port, '127.0.0.1')
  })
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

const port = await findPort(Number(process.env.SIMBASE_PORT || 4173))
const url = `http://localhost:${port}/`
const server = spawn('npm', ['run', 'preview', '--silent', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
})

let opened = false
const openTimer = setTimeout(() => {
  openBrowser(url)
  opened = true
}, 900)

server.on('exit', (code) => {
  clearTimeout(openTimer)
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
