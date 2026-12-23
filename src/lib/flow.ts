import * as THREE from 'three'
import { butaneProps, type ButaneProps } from './butane'
import type { MeshStats } from './mesh'

export type FlowAxis = 'x' | 'y' | 'z'

export interface FlowOptions {
  qLpm: number
  temperatureC: number
  axis: FlowAxis
  nr: number
  nz: number
}

export interface FlowResult {
  qLpm: number
  temperatureC: number
  axis: FlowAxis
  fluid: ButaneProps
  dpPa: number
  dpKPa: number
  qM3S: number
  massFlowGMin: number
  peakSpeedMmS: number
  meanSpeedMmS: number
  minAreaMm2: number
  minAreaRe: number
  minAreaDhMm: number
  inletAreaMm2: number
  outletAreaMm2: number
  iterations: number
  residual: number
  nr: number
  nz: number
  drMm: number
  dzMm: number
  rMaxMm: number
  axialMinMm: number
  axialMaxMm: number
  active: Uint8Array
  speedMmS: Float32Array
  pressureNorm: Float64Array
  axisIndex: number
  uIndex: number
  vIndex: number
  centerU: number
  centerV: number
  minSpeedMmS: number
  maxSpeedMmS: number
}

export interface SliceGrid {
  nr: number
  nz: number
  active: Uint8Array
}

interface Segment {
  u1: number
  a1: number
  u2: number
  a2: number
  aMin: number
  aMax: number
}

function axisMapping(axis: FlowAxis) {
  if (axis === 'x') return { axisIndex: 0, uIndex: 2, vIndex: 1 }
  if (axis === 'y') return { axisIndex: 1, uIndex: 0, vIndex: 2 }
  return { axisIndex: 2, uIndex: 0, vIndex: 1 }
}

export function extractAxisymmetricSlice(
  geometry: THREE.BufferGeometry,
  stats: MeshStats,
  axis: FlowAxis,
  nr: number,
  nz: number,
): { grid: SliceGrid; drMm: number; dzMm: number; rMaxMm: number; axialMinMm: number; axialMaxMm: number; mapping: ReturnType<typeof axisMapping>; centerU: number; centerV: number } {
  const { axisIndex, uIndex, vIndex } = axisMapping(axis)
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute
  const index = geometry.index
  const centerCoords = [stats.center.x, stats.center.y, stats.center.z]
  const centerU = centerCoords[uIndex]
  const centerV = centerCoords[vIndex]
  const size = [stats.size.x, stats.size.y, stats.size.z]
  const mins = [stats.min.x, stats.min.y, stats.min.z]
  const maxs = [stats.max.x, stats.max.y, stats.max.z]
  const axialMin = mins[axisIndex]
  const axialMax = maxs[axisIndex]
  const eps = Math.max(size[uIndex], size[vIndex], size[axisIndex]) * 1e-7

  const segments: Segment[] = []
  const triCount = index ? index.count / 3 : pos.count / 3
  const pts: Array<{ u: number; a: number }> = []
  const addPoint = (u: number, a: number) => {
    for (const p of pts) if (Math.abs(p.u - u) < eps * 10 && Math.abs(p.a - a) < eps * 10) return
    pts.push({ u, a })
  }
  for (let t = 0; t < triCount; t++) {
    const ids = index ? [index.getX(t * 3), index.getX(t * 3 + 1), index.getX(t * 3 + 2)] : [t * 3, t * 3 + 1, t * 3 + 2]
    const a: Array<{ u: number; a: number; v: number }> = []
    for (const id of ids) {
      a.push({
        u: (pos.getComponent(id, uIndex) as number) - centerU,
        a: pos.getComponent(id, axisIndex) as number,
        v: pos.getComponent(id, vIndex) - centerV,
      })
    }
    pts.length = 0
    for (let e = 0; e < 3; e++) {
      const p = a[e]
      const q = a[(e + 1) % 3]
      if (Math.abs(p.v) <= eps) addPoint(p.u, p.a)
      if (p.v * q.v < -eps * eps) {
        const f = p.v / (p.v - q.v)
        addPoint(p.u + (q.u - p.u) * f, p.a + (q.a - p.a) * f)
      }
    }
    if (pts.length >= 2) {
      const p = pts[0]
      const q = pts[1]
      segments.push({ u1: p.u, a1: p.a, u2: q.u, a2: q.a, aMin: Math.min(p.a, q.a), aMax: Math.max(p.a, q.a) })
    }
  }

  let rMax = 0
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getComponent(i, uIndex) as number) - centerU
    const v = (pos.getComponent(i, vIndex) as number) - centerV
    rMax = Math.max(rMax, Math.hypot(u, v))
  }
  if (!(rMax > 0)) rMax = Math.max(stats.size.x, stats.size.y, stats.size.z) / 2
  rMax *= 1.01
  const dr = rMax / nr
  const dz = (axialMax - axialMin) / nz
  const active = new Uint8Array(nr * nz)
  const crossings: number[] = []

  for (let j = 0; j < nz; j++) {
    const a = axialMin + (j + 0.5) * dz
    crossings.length = 0
    for (const s of segments) {
      if (a < s.aMin || a > s.aMax) continue
      const da = s.a2 - s.a1
      if (Math.abs(da) < 1e-12) continue
      const f = (a - s.a1) / da
      if (f < -1e-8 || f > 1 + 1e-8) continue
      const u = s.u1 + (s.u2 - s.u1) * f
      if (u > 1e-7) crossings.push(u)
    }
    if (crossings.length < 2) continue
    crossings.sort((x, y) => x - y)
    const unique: number[] = []
    const mergeTol = Math.max(1e-6, rMax * 1e-4)
    for (const x of crossings) {
      if (!unique.length || x - unique[unique.length - 1] > mergeTol) unique.push(x)
    }
    if (unique.length < 2) continue
    // Pair crossings: regions between pair starts are solid.
    const solid: Array<[number, number]> = []
    for (let k = 0; k + 1 < unique.length; k += 2) solid.push([unique[k], unique[k + 1]])
    const outer = solid.length ? solid[solid.length - 1][1] : 0
    for (let i = 0; i < nr; i++) {
      const r = (i + 0.5) * dr
      if (r >= outer - dr * 0.05) continue
      let insideSolid = false
      for (const [s0, s1] of solid) {
        if (r > s0 + dr * 0.02 && r < s1 - dr * 0.02) {
          insideSolid = true
          break
        }
      }
      if (!insideSolid) active[j * nr + i] = 1
    }
  }
  // Empty axial rows can occur where the outer shell has slots/windows but the bore is still open.
  // Bridge an interior empty row by the intersection of the nearest solid-bounded fluid rows above and below.
  const rowCount = new Array<number>(nz).fill(0)
  for (let j = 0; j < nz; j++) {
    let c = 0
    for (let i = 0; i < nr; i++) c += active[j * nr + i]
    rowCount[j] = c
  }
  for (let j = 0; j < nz; j++) {
    if (rowCount[j] > 0) continue
    let prev = j - 1
    while (prev >= 0 && rowCount[prev] === 0) prev--
    let next = j + 1
    while (next < nz && rowCount[next] === 0) next++
    if (prev >= 0 && next < nz) {
      for (let i = 0; i < nr; i++) {
        if (active[prev * nr + i] && active[next * nr + i]) active[j * nr + i] = 1
      }
    }
  }
  return { grid: { nr, nz, active }, drMm: dr, dzMm: dz, rMaxMm: rMax, axialMinMm: axialMin, axialMaxMm: axialMax, mapping: { axisIndex, uIndex, vIndex }, centerU, centerV }
}

export function runAxisymmetricFlow(geometry: THREE.BufferGeometry, stats: MeshStats, options: FlowOptions): FlowResult {
  const { qLpm, temperatureC, axis, nr, nz } = options
  const fluid = butaneProps(temperatureC)
  const slice = extractAxisymmetricSlice(geometry, stats, axis, nr, nz)
  const { grid, drMm, dzMm, rMaxMm, axialMinMm, axialMaxMm, mapping, centerU, centerV } = slice
  const { active } = grid
  const n = nr * nz
  const dr = drMm * 1e-3
  const dz = dzMm * 1e-3
  const mu = fluid.muVapor
  const rho = fluid.rhoVaporAtm

  let bottomCount = 0
  let topCount = 0
  for (let i = 0; i < nr; i++) {
    if (active[i]) bottomCount++
    if (active[(nz - 1) * nr + i]) topCount++
  }
  if (bottomCount === 0 || topCount === 0) {
    throw new Error('No through-channel found on the axisymmetric cut plane. Use a single closed solid with a bore aligned to the selected flow axis.')
  }

  // Keep only the fluid component connected to the inlet and verify that it reaches the outlet.
  {
    const visited = new Uint8Array(n)
    const queue: number[] = []
    for (let i = 0; i < nr; i++) {
      if (active[i]) {
        visited[i] = 1
        queue.push(i)
      }
    }
    for (let qi = 0; qi < queue.length; qi++) {
      const id = queue[qi]
      const j = Math.floor(id / nr)
      const i = id - j * nr
      const neighbours = [i > 0 ? id - 1 : -1, i < nr - 1 ? id + 1 : -1, j > 0 ? id - nr : -1, j < nz - 1 ? id + nr : -1]
      for (const nb of neighbours) {
        if (nb >= 0 && active[nb] && !visited[nb]) {
          visited[nb] = 1
          queue.push(nb)
        }
      }
    }
    let reachableOutlet = 0
    for (let i = 0; i < nr; i++) {
      const id = (nz - 1) * nr + i
      if (active[id] && visited[id]) reachableOutlet++
    }
    if (reachableOutlet === 0) {
      throw new Error('The extracted channel is disconnected between inlet and outlet. Check the flow axis or use a single through-bore solid.')
    }
    for (let id = 0; id < n; id++) if (active[id] && !visited[id]) active[id] = 0
  }

  const kCell = new Float64Array(n)
  const harmonic = (a: number, b: number) => (a > 0 && b > 0 ? (2 * a * b) / (a + b) : 0)
  // Use the exact local Hagen–Poiseuille profile to set an equivalent Darcy k(r) in each radial fluid interval:
  // tube: k(r) = (R² − r²)/4; annulus: k(r) = [R_o² − r² − (R_o² − R_i²) ln(R_o/r)/ln(R_o/R_i)]/4.
  for (let j = 0; j < nz; j++) {
    let i = 0
    while (i < nr) {
      if (!active[j * nr + i]) {
        i++
        continue
      }
      const i0 = i
      while (i < nr && active[j * nr + i]) i++
      const i1 = i - 1
      const rIn = i0 * dr
      const rOut = (i1 + 1) * dr
      for (let c = i0; c <= i1; c++) {
        const r = (c + 0.5) * dr
        let shape: number
        if (i0 === 0) {
          shape = (rOut * rOut - r * r) / 4
        } else {
          const denom = Math.log(rOut / rIn)
          shape = (rOut * rOut - r * r - (rOut * rOut - rIn * rIn) * (Math.log(rOut / r) / denom)) / 4
        }
        kCell[j * nr + c] = Math.max(shape, 1e-12)
      }
    }
  }

  // Face transmissibilities from harmonic-mean local permeability.
  const tr = new Float64Array(nz * Math.max(0, nr - 1))
  const tz = new Float64Array(Math.max(0, nz - 1) * nr)
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nr - 1; i++) {
      if (active[j * nr + i] && active[j * nr + i + 1]) {
        const rFace = (i + 1) * dr
        const area = 2 * Math.PI * rFace * dz
        tr[j * (nr - 1) + i] = (harmonic(kCell[j * nr + i], kCell[j * nr + i + 1]) * area) / dr
      }
    }
  }
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nr; i++) {
      if (active[j * nr + i] && active[(j + 1) * nr + i]) {
        const r = (i + 0.5) * dr
        const area = 2 * Math.PI * r * dr
        tz[j * nr + i] = (harmonic(kCell[j * nr + i], kCell[(j + 1) * nr + i]) * area) / dz
      }
    }
  }

  const diag = new Float64Array(n)
  const rhs = new Float64Array(n)
  const tBottom = new Float64Array(nr)
  const tTop = new Float64Array(nr)
  const cellAreaZ = new Float64Array(nr)
  for (let i = 0; i < nr; i++) {
    const r = (i + 0.5) * dr
    cellAreaZ[i] = 2 * Math.PI * r * dr
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nr; i++) {
      const id = j * nr + i
      if (!active[id]) continue
      let d = 0
      if (i > 0) d += tr[j * (nr - 1) + i - 1]
      if (i < nr - 1) d += tr[j * (nr - 1) + i]
      if (j > 0) d += tz[(j - 1) * nr + i]
      if (j < nz - 1) d += tz[j * nr + i]
      if (j === 0) {
        const tb = (kCell[id] * cellAreaZ[i]) / (dz / 2)
        tBottom[i] = tb
        d += tb
        rhs[id] += tb
      }
      if (j === nz - 1) {
        const tt = (kCell[id] * cellAreaZ[i]) / (dz / 2)
        tTop[i] = tt
        d += tt
      }
      diag[id] = d
    }
  }

  const x = new Float64Array(n)
  const r = new Float64Array(n)
  const z = new Float64Array(n)
  const direction = new Float64Array(n)
  const ap = new Float64Array(n)
  const applyA = (v: Float64Array, out: Float64Array) => {
    out.fill(0)
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nr; i++) {
        const id = j * nr + i
        if (!active[id]) continue
        let value = diag[id] * v[id]
        if (i > 0) value -= tr[j * (nr - 1) + i - 1] * v[id - 1]
        if (i < nr - 1) value -= tr[j * (nr - 1) + i] * v[id + 1]
        if (j > 0) value -= tz[(j - 1) * nr + i] * v[id - nr]
        if (j < nz - 1) value -= tz[j * nr + i] * v[id + nr]
        out[id] = value
      }
    }
  }
  let initialResidual = 0
  for (let i = 0; i < n; i++) {
    r[i] = active[i] ? rhs[i] : 0
    initialResidual = Math.max(initialResidual, Math.abs(r[i]))
  }
  const residualTarget = Math.max(initialResidual * 1e-9, 1e-22)
  let rz = 0
  for (let i = 0; i < n; i++) {
    if (!active[i]) continue
    z[i] = r[i] / Math.max(diag[i], 1e-30)
    direction[i] = z[i]
    rz += r[i] * z[i]
  }
  let iterations = 0
  let residual = 1
  for (let it = 0; it < 2500; it++) {
    applyA(direction, ap)
    let pAp = 0
    for (let i = 0; i < n; i++) pAp += direction[i] * ap[i]
    if (!(pAp > 0)) break
    const alpha = rz / pAp
    let maxR = 0
    for (let i = 0; i < n; i++) {
      if (!active[i]) continue
      x[i] += alpha * direction[i]
      r[i] -= alpha * ap[i]
      const ar = Math.abs(r[i])
      if (ar > maxR) maxR = ar
    }
    residual = maxR
    iterations = it + 1
    if (residual < residualTarget) break
    let rzNew = 0
    for (let i = 0; i < n; i++) {
      if (!active[i]) continue
      z[i] = r[i] / Math.max(diag[i], 1e-30)
      rzNew += r[i] * z[i]
    }
    const beta = rzNew / rz
    for (let i = 0; i < n; i++) {
      if (!active[i]) continue
      direction[i] = z[i] + beta * direction[i]
    }
    rz = rzNew
  }
  const p = x

  let qRaw = 0
  for (let i = 0; i < nr; i++) {
    if (active[i]) qRaw += tBottom[i] * (1 - p[i])
  }
  if (!(qRaw > 0)) throw new Error('The extracted flow domain did not converge to a positive flow. Check the model axis and that the channel is open at both ends.')
  const qM3S = (qLpm * 1e-3) / 60
  const dpPa = (qM3S * mu) / qRaw

  const uzFace = new Float64Array((nz - 1) * nr)
  const urFace = new Float64Array(nz * (nr - 1))
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nr; i++) {
      if (active[j * nr + i] && active[(j + 1) * nr + i]) {
        uzFace[j * nr + i] = (-harmonic(kCell[j * nr + i], kCell[(j + 1) * nr + i]) / mu) * dpPa * ((p[(j + 1) * nr + i] - p[j * nr + i]) / dz)
      }
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nr - 1; i++) {
      if (active[j * nr + i] && active[j * nr + i + 1]) {
        urFace[j * (nr - 1) + i] = (-harmonic(kCell[j * nr + i], kCell[j * nr + i + 1]) / mu) * dpPa * ((p[j * nr + i + 1] - p[j * nr + i]) / dr)
      }
    }
  }

  const speed = new Float32Array(n)
  let peak = 0
  let sumSpeed = 0
  let countActive = 0
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nr; i++) {
      const id = j * nr + i
      if (!active[id]) continue
      let uz = 0
      if (j > 0 && active[(j - 1) * nr + i]) uz += 0.5 * uzFace[(j - 1) * nr + i]
      if (j < nz - 1 && active[(j + 1) * nr + i]) uz += 0.5 * uzFace[j * nr + i]
      if (j === 0) uz += 0.5 * ((-kCell[id] / mu) * dpPa * ((p[id] - 1) / (dz / 2)))
      if (j === nz - 1) uz += 0.5 * ((-kCell[id] / mu) * dpPa * ((0 - p[id]) / (dz / 2)))
      let ur = 0
      if (i > 0 && active[j * nr + i - 1]) ur += 0.5 * urFace[j * (nr - 1) + i - 1]
      if (i < nr - 1 && active[j * nr + i + 1]) ur += 0.5 * urFace[j * (nr - 1) + i]
      const magnitude = Math.hypot(ur, uz) * 1000
      speed[id] = magnitude
      if (magnitude > peak) peak = magnitude
      sumSpeed += magnitude
      countActive++
    }
  }

  let minArea = Infinity
  let inletArea = 0
  let outletArea = 0
  for (let j = 0; j < nz; j++) {
    let rowArea = 0
    for (let i = 0; i < nr; i++) if (active[j * nr + i]) rowArea += Math.PI * ((i + 1) * dr) ** 2 - Math.PI * (i * dr) ** 2
    if (rowArea > 0) minArea = Math.min(minArea, rowArea)
    if (j === 0) inletArea = rowArea
    if (j === nz - 1) outletArea = rowArea
  }
  if (!Number.isFinite(minArea)) minArea = 0
  const minAreaM2 = minArea
  const dhM = 2 * Math.sqrt(minAreaM2 / Math.PI)
  const minAreaRe = (rho * (qM3S / minAreaM2) * dhM) / mu

  return {
    qLpm,
    temperatureC,
    axis,
    fluid,
    dpPa,
    dpKPa: dpPa / 1000,
    qM3S,
    massFlowGMin: rho * qLpm,
    peakSpeedMmS: peak,
    meanSpeedMmS: countActive ? sumSpeed / countActive : 0,
    minAreaMm2: minAreaM2 * 1e6,
    minAreaRe,
    minAreaDhMm: dhM * 1000,
    inletAreaMm2: inletArea * 1e6,
    outletAreaMm2: outletArea * 1e6,
    iterations,
    residual,
    nr,
    nz,
    drMm,
    dzMm,
    rMaxMm,
    axialMinMm,
    axialMaxMm,
    active,
    speedMmS: speed,
    pressureNorm: p,
    axisIndex: mapping.axisIndex,
    uIndex: mapping.uIndex,
    vIndex: mapping.vIndex,
    centerU,
    centerV,
    minSpeedMmS: 0,
    maxSpeedMmS: peak,
  }
}

const FLOW_STOPS: Array<[number, [number, number, number]]> = [
  [0, [30, 58, 95]],
  [0.25, [37, 123, 158]],
  [0.52, [75, 180, 166]],
  [0.76, [233, 185, 92]],
  [1, [227, 91, 58]],
]

export function speedColor(t: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, t))
  for (let i = 0; i < FLOW_STOPS.length - 1; i++) {
    const [t0, c0] = FLOW_STOPS[i]
    const [t1, c1] = FLOW_STOPS[i + 1]
    if (x >= t0 && x <= t1) {
      const f = (x - t0) / (t1 - t0)
      return [c0[0] + (c1[0] - c0[0]) * f, c0[1] + (c1[1] - c0[1]) * f, c0[2] + (c1[2] - c0[2]) * f]
    }
  }
  return FLOW_STOPS[FLOW_STOPS.length - 1][1]
}

export function buildFlowColoredGeometry(geometry: THREE.BufferGeometry, flow: FlowResult): THREE.BufferGeometry {
  const out = geometry.clone()
  const pos = out.getAttribute('position') as THREE.BufferAttribute
  const colors = new Float32Array(pos.count * 3)
  const base: [number, number, number] = [163, 174, 180]
  const { axisIndex, uIndex, vIndex, centerU, centerV } = flow
  const max = Math.max(flow.peakSpeedMmS, 1e-6)
  const min = Math.max(max * 0.02, 0.2)
  const logSpan = Math.log(max / min)
  for (let n = 0; n < pos.count; n++) {
    const a = pos.getComponent(n, axisIndex) as number
    const u = (pos.getComponent(n, uIndex) as number) - centerU
    const v = (pos.getComponent(n, vIndex) as number) - centerV
    const r = Math.hypot(u, v)
    const i = Math.floor(r / flow.drMm)
    const j = Math.floor((a - flow.axialMinMm) / flow.dzMm)
    let c = base
    let best = 0
    let bestDist = Infinity
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const jj = j + dj
        const ii = i + di
        if (ii < 0 || ii >= flow.nr || jj < 0 || jj >= flow.nz) continue
        const id = jj * flow.nr + ii
        if (!flow.active[id] || flow.speedMmS[id] <= 0) continue
        const cr = (ii + 0.5) * flow.drMm
        const ca = flow.axialMinMm + (jj + 0.5) * flow.dzMm
        const dist = Math.abs(cr - r) + Math.abs(ca - a)
        if (dist < bestDist) {
          bestDist = dist
          best = flow.speedMmS[id]
        }
      }
    }
    if (best > 0 && bestDist < flow.drMm * 2.5) {
      const t = logSpan > 0 ? Math.log(Math.max(best, min) / min) / logSpan : 0.5
      c = speedColor(t)
    }
    colors[n * 3] = c[0] / 255
    colors[n * 3 + 1] = c[1] / 255
    colors[n * 3 + 2] = c[2] / 255
  }
  out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  return out
}

export function formatSigned(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—'
  if (v !== 0 && (Math.abs(v) < 0.001 || Math.abs(v) >= 100000)) return v.toExponential(digits)
  return v.toFixed(digits)
}
