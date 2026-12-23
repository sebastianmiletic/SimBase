import * as THREE from 'three'
import { effectiveYield, type Material } from './materials'

export interface TopologyInput {
  loadN: number
  lengthMm: number
  heightMm: number
  thicknessMm: number
  volumeFraction: number
  targetSF: number
  nelx: number
  material: Material
}

export interface TopologyResult {
  nelx: number
  nely: number
  lengthMm: number
  heightMm: number
  thicknessMm: number
  volumeFractionTarget: number
  volumeFractionActual: number
  activeCount: number
  active: Uint8Array
  density: Float32Array
  massG: number
  deflectionMm: number
  stiffnessNmm: number
  maxStressMPa: number
  p99StressMPa: number
  safetyFactor: number
  feasible: boolean
  iterations: number
  convergence: number
  complianceHistory: number[]
  geometry: THREE.BufferGeometry
  material: Material
  loadN: number
  gridLabel: string
}

const NU = 0.3
const EMIN = 1e-6
const PENAL = 3
const FILTER_RADIUS = 1.5

function q4Stiffness(ax: number, ay: number, E: number, nu: number, thickness: number): number[] {
  const D = [
    [E / (1 - nu * nu), (E * nu) / (1 - nu * nu), 0],
    [(E * nu) / (1 - nu * nu), E / (1 - nu * nu), 0],
    [0, 0, E / (2 * (1 + nu))],
  ]
  const xi = [-1, 1, 1, -1]
  const eta = [-1, -1, 1, 1]
  const gauss = [-1 / Math.sqrt(3), 1 / Math.sqrt(3)]
  const Ke = new Array(64).fill(0)
  const detJ = (ax * ay) / 4
  for (const gx of gauss) {
    for (const gy of gauss) {
      const B = new Array(24).fill(0)
      for (let a = 0; a < 4; a++) {
        const dNdxi = 0.25 * xi[a] * (1 + eta[a] * gy)
        const dNdeta = 0.25 * eta[a] * (1 + xi[a] * gx)
        const dNdx = dNdxi * (2 / ax)
        const dNdy = dNdeta * (2 / ay)
        B[0 * 8 + a * 2] = dNdx
        B[1 * 8 + a * 2 + 1] = dNdy
        B[2 * 8 + a * 2] = dNdy
        B[2 * 8 + a * 2 + 1] = dNdx
      }
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          let val = 0
          for (let i = 0; i < 3; i++) {
            for (let j = 0; j < 3; j++) val += B[i * 8 + r] * D[i][j] * B[j * 8 + c]
          }
          Ke[r * 8 + c] += val * detJ * thickness
        }
      }
    }
  }
  return Ke
}

function elementDofs(nelx: number, nely: number): Int32Array {
  const out = new Int32Array(nelx * nely * 8)
  let p = 0
  for (let j = 0; j < nely; j++) {
    for (let i = 0; i < nelx; i++) {
      const n0 = j * (nelx + 1) + i
      const n1 = j * (nelx + 1) + i + 1
      const n2 = (j + 1) * (nelx + 1) + i + 1
      const n3 = (j + 1) * (nelx + 1) + i
      const nodes = [n0, n1, n2, n3]
      for (const n of nodes) {
        out[p++] = 2 * n
        out[p++] = 2 * n + 1
      }
    }
  }
  return out
}

interface LoadCase {
  ndof: number
  fixed: Uint8Array
  force: Float64Array
  loadedNodes: number[]
  elemDofs: Int32Array
}

function setupLoadCase(nelx: number, nely: number, loadN: number): LoadCase {
  const ndof = 2 * (nelx + 1) * (nely + 1)
  const fixed = new Uint8Array(ndof)
  for (let j = 0; j <= nely; j++) {
    const node = j * (nelx + 1)
    fixed[2 * node] = 1
    fixed[2 * node + 1] = 1
  }
  const force = new Float64Array(ndof)
  const center = Math.floor(nely / 2)
  const loadedNodes: number[] = []
  for (const dj of [-1, 0, 1]) {
    const j = center + dj
    if (j < 0 || j > nely) continue
    const node = j * (nelx + 1) + nelx
    loadedNodes.push(node)
  }
  const share = loadN / loadedNodes.length
  for (const node of loadedNodes) force[2 * node + 1] -= share
  return { ndof, fixed, force, loadedNodes, elemDofs: elementDofs(nelx, nely) }
}

function applyStiffness(
  out: Float64Array,
  u: Float64Array,
  density: Float64Array | number[],
  model: LoadCase,
  Ke: number[],
  nelx: number,
  nely: number,
): void {
  out.fill(0)
  const ed = model.elemDofs
  const ne = nelx * nely
  for (let e = 0; e < ne; e++) {
    const rho = density[e]
    if (rho <= 0) continue
    const Ee = EMIN + Math.pow(rho, PENAL) * (1 - EMIN)
    const base = e * 8
    for (let a = 0; a < 8; a++) {
      const da = ed[base + a]
      let sum = 0
      for (let b = 0; b < 8; b++) sum += Ke[a * 8 + b] * u[ed[base + b]]
      out[da] += Ee * sum
    }
  }
}

function solveLinear(
  density: Float64Array | number[],
  model: LoadCase,
  Ke: number[],
  nelx: number,
  nely: number,
  initial?: Float64Array,
  tolerance = 1e-7,
  maxIter = 2600,
): { u: Float64Array; iterations: number } {
  const n = model.ndof
  const diag = new Float64Array(n)
  const ed = model.elemDofs
  const ne = nelx * nely
  for (let e = 0; e < ne; e++) {
    const rho = density[e]
    if (rho <= 0) continue
    const Ee = EMIN + Math.pow(rho, PENAL) * (1 - EMIN)
    const base = e * 8
    for (let a = 0; a < 8; a++) diag[ed[base + a]] += Ee * Ke[a * 8 + a]
  }
  const u = new Float64Array(n)
  if (initial) u.set(initial)
  for (let i = 0; i < n; i++) if (model.fixed[i]) u[i] = 0
  const Ap = new Float64Array(n)
  applyStiffness(Ap, u, density, model, Ke, nelx, nely)
  const r = new Float64Array(n)
  const z = new Float64Array(n)
  const p = new Float64Array(n)
  let fmax = 0
  let rz = 0
  for (let i = 0; i < n; i++) {
    if (model.fixed[i]) {
      r[i] = 0
      continue
    }
    r[i] = model.force[i] - Ap[i]
    fmax = Math.max(fmax, Math.abs(model.force[i]))
    z[i] = r[i] / Math.max(diag[i], 1e-30)
    p[i] = z[i]
    rz += r[i] * z[i]
  }
  const target = Math.max(fmax, 1e-12) * tolerance
  let iterations = 0
  for (let it = 0; it < maxIter; it++) {
    iterations = it + 1
    applyStiffness(Ap, p, density, model, Ke, nelx, nely)
    let pAp = 0
    for (let i = 0; i < n; i++) pAp += p[i] * Ap[i]
    if (!(pAp > 0)) break
    const alpha = rz / pAp
    let maxR = 0
    for (let i = 0; i < n; i++) {
      if (model.fixed[i]) continue
      u[i] += alpha * p[i]
      r[i] -= alpha * Ap[i]
      const ar = Math.abs(r[i])
      if (ar > maxR) maxR = ar
    }
    if (maxR < target) break
    let rzNew = 0
    for (let i = 0; i < n; i++) {
      if (model.fixed[i]) continue
      z[i] = r[i] / Math.max(diag[i], 1e-30)
      rzNew += r[i] * z[i]
    }
    const beta = rzNew / rz
    for (let i = 0; i < n; i++) {
      if (model.fixed[i]) p[i] = 0
      else p[i] = z[i] + beta * p[i]
    }
    rz = rzNew
  }
  return { u, iterations }
}

function filterNeighbors(nelx: number, nely: number): { start: Int32Array; indices: Int32Array; weights: Float32Array; Hs: Float64Array } {
  const lists: Array<{ j: number; w: number }> = []
  const radius = FILTER_RADIUS
  const maxNeighbors = Math.ceil(Math.PI * radius * radius) + 12
  const start = new Int32Array(nelx * nely + 1)
  const indices = new Int32Array(nelx * nely * maxNeighbors)
  const weights = new Float32Array(nelx * nely * maxNeighbors)
  const Hs = new Float64Array(nelx * nely)
  let ptr = 0
  lists.length = 0
  for (let j = 0; j < nely; j++) {
    for (let i = 0; i < nelx; i++) {
      const e = j * nelx + i
      start[e] = ptr
      let hs = 0
      const j0 = Math.max(0, Math.floor(j - radius))
      const j1 = Math.min(nely - 1, Math.ceil(j + radius))
      const i0 = Math.max(0, Math.floor(i - radius))
      const i1 = Math.min(nelx - 1, Math.ceil(i + radius))
      for (let jj = j0; jj <= j1; jj++) {
        for (let ii = i0; ii <= i1; ii++) {
          const d = Math.hypot(i - ii, j - jj)
          if (d >= radius) continue
          const w = radius - d
          indices[ptr] = jj * nelx + ii
          weights[ptr] = w
          hs += w
          ptr++
        }
      }
      Hs[e] = hs
    }
  }
  start[nelx * nely] = ptr
  return { start, indices, weights, Hs: Hs.slice(), }
}

function filterField(field: Float64Array, filter: ReturnType<typeof filterNeighbors>, ne: number): Float64Array {
  const out = new Float64Array(ne)
  for (let e = 0; e < ne; e++) {
    let sum = 0
    for (let q = filter.start[e]; q < filter.start[e + 1]; q++) sum += filter.weights[q] * field[filter.indices[q]]
    out[e] = sum / filter.Hs[e]
  }
  return out
}

function filterSensitivity(dc: Float64Array, filter: ReturnType<typeof filterNeighbors>, ne: number): Float64Array {
  const out = new Float64Array(ne)
  for (let i = 0; i < ne; i++) {
    const factor = dc[i] / filter.Hs[i]
    for (let q = filter.start[i]; q < filter.start[i + 1]; q++) out[filter.indices[q]] += filter.weights[q] * factor
  }
  return out
}

function updateOC(
  rho: Float64Array,
  dc: Float64Array,
  ne: number,
  volumeTarget: number,
  move = 0.2,
): { rho: Float64Array; lambda: number } {
  let l1 = 1e-9
  let l2 = 1e9
  let lambda = 1
  const next = new Float64Array(ne)
  for (let iter = 0; iter < 90; iter++) {
    lambda = 0.5 * (l1 + l2)
    let sum = 0
    for (let e = 0; e < ne; e++) {
      const be = Math.max(0, -dc[e]) / lambda
      const factor = Math.sqrt(be)
      const cand = Math.min(1, Math.max(0.001, Math.max(rho[e] - move, Math.min(rho[e] + move, rho[e] * factor))))
      next[e] = cand
      sum += cand
    }
    if (sum > volumeTarget) l1 = lambda
    else l2 = lambda
  }
  return { rho: next, lambda }
}

function elementEnergies(u: Float64Array, model: LoadCase, Ke: number[], nelx: number, nely: number): Float64Array {
  const ne = nelx * nely
  const out = new Float64Array(ne)
  const ed = model.elemDofs
  for (let e = 0; e < ne; e++) {
    let sum = 0
    const base = e * 8
    for (let a = 0; a < 8; a++) {
      let s = 0
      for (let b = 0; b < 8; b++) s += Ke[a * 8 + b] * u[ed[base + b]]
      sum += u[ed[base + a]] * s
    }
    out[e] = sum
  }
  return out
}

function computeStresses(
  u: Float64Array,
  model: LoadCase,
  active: Uint8Array,
  nelx: number,
  nely: number,
  ax: number,
  ay: number,
  E: number,
  nu: number,
): { max: number; p99: number; values: number[] } {
  const D = [
    [E / (1 - nu * nu), (E * nu) / (1 - nu * nu), 0],
    [(E * nu) / (1 - nu * nu), E / (1 - nu * nu), 0],
    [0, 0, E / (2 * (1 + nu))],
  ]
  const xi = [-1, 1, 1, -1]
  const eta = [-1, -1, 1, 1]
  const B = new Array(24).fill(0)
  for (let a = 0; a < 4; a++) {
    const dNdx = 0.25 * xi[a] * (2 / ax)
    const dNdy = 0.25 * eta[a] * (2 / ay)
    B[a * 2] = dNdx
    B[2 * 8 + a * 2] = dNdy
    B[1 * 8 + a * 2 + 1] = dNdy
    B[2 * 8 + a * 2 + 1] = dNdx
  }
  const ed = model.elemDofs
  const values: number[] = []
  for (let e = 0; e < nelx * nely; e++) {
    if (!active[e]) continue
    const base = e * 8
    const eps = [0, 0, 0]
    for (let i = 0; i < 3; i++) {
      let s = 0
      for (let k = 0; k < 8; k++) s += B[i * 8 + k] * u[ed[base + k]]
      eps[i] = s
    }
    const sx = D[0][0] * eps[0] + D[0][1] * eps[1]
    const sy = D[1][0] * eps[0] + D[1][1] * eps[1]
    const txy = D[2][2] * eps[2]
    const vm = Math.sqrt(Math.max(0, sx * sx - sx * sy + sy * sy + 3 * txy * txy))
    values.push(vm)
  }
  values.sort((a, b) => a - b)
  const max = values.length ? values[values.length - 1] : 0
  const p99 = values.length ? values[Math.min(values.length - 1, Math.floor(values.length * 0.99))] : 0
  return { max, p99, values }
}

function keepLargestComponent(active: Uint8Array, nelx: number, nely: number): Uint8Array {
  const ne = nelx * nely
  const seen = new Uint8Array(ne)
  const components: number[][] = []
  for (let e = 0; e < ne; e++) {
    if (!active[e] || seen[e]) continue
    const comp: number[] = []
    const stack = [e]
    seen[e] = 1
    while (stack.length) {
      const cur = stack.pop()!
      comp.push(cur)
      const i = cur % nelx
      const j = Math.floor(cur / nelx)
      const candidates = [
        i > 0 ? cur - 1 : -1,
        i < nelx - 1 ? cur + 1 : -1,
        j > 0 ? cur - nelx : -1,
        j < nely - 1 ? cur + nelx : -1,
      ]
      for (const n of candidates) {
        if (n >= 0 && active[n] && !seen[n]) {
          seen[n] = 1
          stack.push(n)
        }
      }
    }
    components.push(comp)
  }
  if (!components.length) return active
  // keep components that are structurally relevant: any component at least 1.5% of total active, or touches the fixed left edge
  const total = components.reduce((s, c) => s + c.length, 0)
  const out = new Uint8Array(ne)
  for (const comp of components) {
    const touchesSupport = comp.some((e) => e % nelx === 0)
    if (touchesSupport || comp.length >= Math.max(8, total * 0.015)) {
      for (const e of comp) out[e] = 1
    }
  }
  return out
}

export function buildTopologyGeometry(active: Uint8Array, nelx: number, nely: number, L: number, H: number, thickness: number): THREE.BufferGeometry {
  const ax = L / nelx
  const ay = H / nely
  const z0 = -thickness / 2
  const z1 = thickness / 2
  const positions: number[] = []
  const at = (i: number, j: number) => (i >= 0 && i < nelx && j >= 0 && j < nely && active[j * nelx + i] ? 1 : 0)
  const tri = (a: number[], b: number[], c: number[]) => { positions.push(...a, ...b, ...c) }
  for (let j = 0; j < nely; j++) {
    for (let i = 0; i < nelx; i++) {
      if (!active[j * nelx + i]) continue
      const xa = i * ax
      const xb = xa + ax
      const ya = j * ay
      const yb = ya + ay
      // +Z and -Z
      tri([xa, ya, z1], [xb, ya, z1], [xb, yb, z1]); tri([xa, ya, z1], [xb, yb, z1], [xa, yb, z1])
      tri([xa, ya, z0], [xb, yb, z0], [xb, ya, z0]); tri([xa, ya, z0], [xa, yb, z0], [xb, yb, z0])
      if (!at(i + 1, j)) { tri([xb, ya, z0], [xb, yb, z0], [xb, yb, z1]); tri([xb, ya, z0], [xb, yb, z1], [xb, ya, z1]) }
      if (!at(i - 1, j)) { tri([xa, ya, z0], [xa, yb, z1], [xa, yb, z0]); tri([xa, ya, z0], [xa, ya, z1], [xa, yb, z1]) }
      if (!at(i, j + 1)) { tri([xa, yb, z0], [xa, yb, z1], [xb, yb, z1]); tri([xa, yb, z0], [xb, yb, z1], [xb, yb, z0]) }
      if (!at(i, j - 1)) { tri([xa, ya, z0], [xb, ya, z0], [xb, ya, z1]); tri([xa, ya, z0], [xb, ya, z1], [xa, ya, z1]) }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}

export async function runTopologyDesign(
  input: TopologyInput,
  onProgress?: (progress: number, iteration: number) => void,
  iterations = 58,
): Promise<TopologyResult> {
  const { loadN, lengthMm, heightMm, thicknessMm, volumeFraction, targetSF, nelx, material } = input
  const nely = Math.max(10, Math.round((nelx * heightMm) / lengthMm))
  const ne = nelx * nely
  const ndof = 2 * (nelx + 1) * (nely + 1)
  const ax = lengthMm / nelx
  const ay = heightMm / nely
  const Eunit = 1
  const KeUnit = q4Stiffness(1, 1, Eunit, NU, 1)
  const optCase = setupLoadCase(nelx, nely, 1)
  const filter = filterNeighbors(nelx, nely)
  const rho = new Float64Array(ne).fill(volumeFraction)
  let u: Float64Array<ArrayBufferLike> = new Float64Array(ndof)
  const volumeTarget = volumeFraction * ne
  let convergence = 1
  const complianceHistory: number[] = []
  let solved = 0

  for (let it = 0; it < iterations; it++) {
    const rhoTilde = filterField(rho, filter, ne)
    const EeField = new Float64Array(ne)
    for (let e = 0; e < ne; e++) EeField[e] = EMIN + Math.pow(rhoTilde[e], PENAL) * (1 - EMIN)
    const solvedNow = solveLinear(rhoTilde, optCase, KeUnit, nelx, nely, u, 1e-8, 900)
    u = solvedNow.u
    solved = solvedNow.iterations
    const energies = elementEnergies(u, optCase, KeUnit, nelx, nely)
    const dcRaw = new Float64Array(ne)
    for (let e = 0; e < ne; e++) dcRaw[e] = -PENAL * Math.pow(Math.max(rhoTilde[e], 1e-9), PENAL - 1) * (1 - EMIN) * energies[e]
    const dc = filterSensitivity(dcRaw, filter, ne)
    const { rho: next } = updateOC(rho, dc, ne, volumeTarget, 0.2)
    let change = 0
    for (let e = 0; e < ne; e++) change = Math.max(change, Math.abs(next[e] - rho[e]))
    convergence = change
    let compliance = 0
    for (let e = 0; e < ne; e++) compliance += EeField[e] * energies[e]
    complianceHistory.push(compliance)
    rho.set(next)
    if (onProgress) onProgress((it + 1) / iterations, it + 1)
    if (it % 3 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0))
    if (it > 12 && change < 0.008) break
  }

  const rhoTildeFinal = filterField(rho, filter, ne)
  let active: Uint8Array<ArrayBufferLike> = new Uint8Array(ne)
  for (let e = 0; e < ne; e++) active[e] = rhoTildeFinal[e] >= 0.5 ? 1 : 0
  active = keepLargestComponent(active, nelx, nely)
  let activeCount = 0
  for (const a of active) activeCount += a
  if (!activeCount) {
    // fallback: keep the densest 20% of elements
    const order = Array.from({ length: ne }, (_, i) => i).sort((a, b) => rhoTildeFinal[b] - rhoTildeFinal[a])
    for (let k = 0; k < Math.max(1, Math.floor(ne * volumeFraction)); k++) active[order[k]] = 1
    activeCount = Math.max(1, Math.floor(ne * volumeFraction))
  }
  const binary = new Float64Array(ne)
  for (let e = 0; e < ne; e++) binary[e] = active[e]

  // Physical verification on the thresholded voxel topology.
  const Ephys = material.E_GPa * 1000 * material.knockdown
  const KePhys = q4Stiffness(ax, ay, Ephys, NU, thicknessMm)
  const physCase = setupLoadCase(nelx, nely, loadN)
  const solvedPhys = solveLinear(binary, physCase, KePhys, nelx, nely, undefined, 1e-8, 2600)
  let deflection = 0
  for (const node of physCase.loadedNodes) deflection = Math.max(deflection, Math.abs(solvedPhys.u[2 * node + 1]))
  const stress = computeStresses(solvedPhys.u, physCase, active, nelx, nely, ax, ay, Ephys, NU)
  const massG = (activeCount * ax * ay * thicknessMm / 1000) * material.densityGCm3
  const geometry = buildTopologyGeometry(active, nelx, nely, lengthMm, heightMm, thicknessMm)
  const safetyFactor = effectiveYield(material) / Math.max(stress.max, 1e-9)
  const gridLabel = `${nelx} × ${nely}`

  return {
    nelx,
    nely,
    lengthMm,
    heightMm,
    thicknessMm,
    volumeFractionTarget: volumeFraction,
    volumeFractionActual: activeCount / ne,
    activeCount,
    active,
    density: new Float32Array(rhoTildeFinal),
    massG,
    deflectionMm: deflection,
    stiffnessNmm: deflection > 0 ? loadN / deflection : 0,
    maxStressMPa: stress.max,
    p99StressMPa: stress.p99,
    safetyFactor,
    feasible: safetyFactor >= targetSF,
    iterations: Math.min(iterations, complianceHistory.length),
    convergence,
    complianceHistory,
    geometry,
    material,
    loadN,
    gridLabel,
  }
}

export function topologyToAsciiStl(result: TopologyResult, name = 'SimBase_topology'): string {
  const pos = result.geometry.getAttribute('position')
  const lines = [`solid ${name}`]
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const n = new THREE.Vector3()
  for (let t = 0; t < pos.count / 3; t++) {
    a.fromBufferAttribute(pos, t * 3)
    b.fromBufferAttribute(pos, t * 3 + 1)
    c.fromBufferAttribute(pos, t * 3 + 2)
    n.subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize()
    lines.push(`  facet normal ${n.x.toExponential(6)} ${n.y.toExponential(6)} ${n.z.toExponential(6)}`)
    lines.push('    outer loop')
    for (const v of [a, b, c]) lines.push(`      vertex ${v.x.toExponential(6)} ${v.y.toExponential(6)} ${v.z.toExponential(6)}`)
    lines.push('    endloop', '  endfacet')
  }
  lines.push(`endsolid ${name}`, '')
  return lines.join('\n')
}

export function downloadTopologyStl(result: TopologyResult) {
  const blob = new Blob([topologyToAsciiStl(result)], { type: 'model/stl' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `SimBase_topology_${result.material.id}_${result.nelx}x${result.nely}.stl`
  anchor.click()
  URL.revokeObjectURL(url)
}
