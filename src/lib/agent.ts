import * as THREE from 'three'
import { topologyColorRGB } from './topology'

export type AgentPresetId = 'cantilever' | 'wall_bracket' | 'motor_mount' | 'mbb_beam'
export type AgentResolution = 'coarse' | 'full'
export type AgentColorMode = 'stress' | 'mono'

export interface AgentPreset {
  id: AgentPresetId
  label: string
  blurb: string
  material: string
  volumeFraction: number
}

export const AGENT_PRESETS: AgentPreset[] = [
  { id: 'cantilever', label: 'Cantilever', blurb: 'AlSi10Mg · 1 kN tip load · LPBF', material: 'AlSi10Mg', volumeFraction: 0.3 },
  { id: 'wall_bracket', label: 'Wall bracket', blurb: 'PLA · shelf load · two M6 bolts', material: 'PLA', volumeFraction: 0.2 },
  { id: 'motor_mount', label: 'Motor mount', blurb: 'PA12 · 2 load cases · SLS', material: 'PA12', volumeFraction: 0.3 },
  { id: 'mbb_beam', label: 'MBB beam', blurb: 'PLA · symmetry plane · FDM', material: 'PLA', volumeFraction: 0.25 },
]

export interface AgentPresetOption {
  id: AgentPresetId
  label: string
}

export interface AgentBaseResponse {
  ok?: boolean
  error?: string
  message?: string
  errors?: string[]
  hint?: string
}

export interface AgentJobStatus extends AgentBaseResponse {
  state?: 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'stale'
  iteration?: number
  beta?: number
  compliance?: number
  change?: number
  grayness_pct?: number
  volume_fraction?: number
  elapsed_s?: number
  eta_s?: number
  max_iter?: number
  message?: string
  result?: Record<string, unknown>
  attempt?: number
}

export interface AgentOptimization {
  status?: string
  iterations?: number
  compliance?: number
  grayness_pct?: number
  volume_fraction?: number
  n_elements?: number
  elapsed_s?: number
  seconds_per_iter?: number
  resolution?: string
  grid?: { nx: number; ny: number; nz: number; h: number }
}

export interface AgentSurface {
  ok?: boolean
  watertight?: boolean
  winding_consistent?: boolean
  volume_mm3?: number
  target_volume_mm3?: number
  volume_error_pct?: number
  body_count?: number
  face_count?: number
  mass_g?: number
  fail_flags?: string[]
  iso_level?: number
  smoothing_iterations?: number
  stack?: string
}

export interface AgentValidationCheck {
  check: string
  rule?: string
  required?: number | null
  achieved?: string | number
  pass: boolean
  warning_only?: boolean
  skipped?: boolean
}

export interface AgentValidation {
  ok?: boolean
  passed?: boolean
  error?: string
  message?: string
  checks?: AgentValidationCheck[]
  achieved_safety_factor?: number
  required_safety_factor?: number
  max_displacement_mm?: number
  max_displacement_limit_mm?: number | null
  weighted_compliance_Nmm?: number
  optimization_compliance_Nmm?: number
  n_solid_voxels?: number
  hotspots?: Array<{ centroid_mm: number[]; max_utilization: number; volume_pct: number }>
  warnings?: string[]
  solver?: { method?: string; cg_iters?: number; seconds?: number }
  vtu?: string
}

export interface AgentPrint {
  process?: string
  recommended_orientation?: string
  recommended?: {
    overhang_pct?: number
    overhang_area_mm2?: number
    support_volume_mm3?: number
    build_height_mm?: number
    direction?: number[]
    fits_build_volume?: boolean
  }
  ranking?: string[]
  thin_walls?: Record<string, unknown>
  enclosed_voids?: { count?: number; volumes_mm3?: number[] }
  warnings?: string[]
}

export interface AgentSummaryAttempt {
  n: number
  resolution: string
  spec_version: number
  state?: string
  status?: string
  compliance?: number
  grayness_pct?: number
  surface_ok?: boolean
  mass_g?: number
  validation_passed?: boolean
  achieved_safety_factor?: number
  max_displacement_mm?: number
  recommended_orientation?: string
}

export interface AgentSummary extends AgentBaseResponse {
  run_id?: string
  title?: string
  status?: string
  approved?: boolean
  final?: { stl?: string; report?: string; validated?: boolean; orientation?: string } | null
  attempts?: AgentSummaryAttempt[]
}

export interface AgentFinal extends AgentBaseResponse {
  stl?: string
  report?: string
  validated?: boolean
  folder?: string
}

export interface AgentSurfaceColors extends AgentBaseResponse {
  field?: string
  face_count?: number
  face_values?: number[]
  min_mpa?: number
  max_mpa?: number
  p99_mpa?: number
  source?: string
}

export interface AgentStatus {
  ok: boolean
  engine: string
  version: string
  runs_dir: string
  features: string[]
}

export interface AgentProgress {
  iteration?: number
  beta?: number
  compliance?: number
  graynessPct?: number
  elapsedS?: number
  etaS?: number
  maxIter?: number
  message?: string
}

export const AGENT_API = '/ta/api'
export const AGENT_LOCAL_API = '/api/simbase'

export async function getAgentStatus(): Promise<AgentStatus | null> {
  // The public GitHub Pages build is static: skip the probe so it stays cleanly offline.
  if (typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io')) return null
  try {
    const response = await fetch(`${AGENT_LOCAL_API}/status`, { cache: 'no-store' })
    if (!response.ok) return null
    const data = (await response.json()) as AgentStatus
    return data?.ok ? data : null
  } catch {
    return null
  }
}

export async function agentService<T extends AgentBaseResponse = AgentBaseResponse>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const response = await fetch(`${AGENT_API}/service/${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Topology-UI': '1' },
    body: JSON.stringify(args),
  })
  const text = await response.text()
  let data: T & { message?: string } = {} as T
  try {
    data = JSON.parse(text) as T
  } catch {
    throw new Error(text || `Topology Agent returned HTTP ${response.status}`)
  }
  if (!response.ok) throw new Error(data.message || `Topology Agent returned HTTP ${response.status}`)
  return data
}

export function agentError(result: AgentBaseResponse, fallback: string): Error {
  const detail = result.errors?.length ? result.errors.join('; ') : result.message || result.error || result.hint
  return new Error(detail || fallback)
}

export function agentImageUrl(runId: string, view: string, attempt?: number | null): string {
  const suffix = attempt ? `?attempt=${attempt}` : ''
  return `${AGENT_API}/runs/${encodeURIComponent(runId)}/image/${encodeURIComponent(view)}${suffix}`
}

export function agentFileUrl(runId: string, kind: 'stl' | 'final_stl' | 'report', attempt?: number | null): string {
  const suffix = kind === 'stl' && attempt ? `?attempt=${attempt}` : ''
  return `${AGENT_API}/runs/${encodeURIComponent(runId)}/file/${kind}${suffix}`
}

export async function agentSurfaceColors(runId: string, attempt: number): Promise<AgentSurfaceColors> {
  const response = await fetch(`${AGENT_LOCAL_API}/surface-colors/${encodeURIComponent(runId)}/${attempt}`, { cache: 'no-store' })
  const data = (await response.json()) as AgentSurfaceColors
  if (!response.ok || !data.ok) throw agentError(data, 'Could not load validation stress colours.')
  return data
}

export async function fetchAgentSurfaceStl(runId: string, attempt: number, name: string): Promise<LoadedLike> {
  const response = await fetch(agentFileUrl(runId, 'stl', attempt), { cache: 'no-store' })
  if (!response.ok) throw new Error(`Could not fetch Topology Agent STL (HTTP ${response.status}).`)
  return { buffer: await response.arrayBuffer(), name }
}

interface LoadedLike {
  buffer: ArrayBuffer
  name: string
}

export function colorGeometryByFaceValues(
  geometry: THREE.BufferGeometry,
  faceValues: number[],
  scaleMax: number,
): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position')
  const colors = new Float32Array(pos.count * 3)
  const faces = Math.min(Math.floor(pos.count / 3), faceValues.length)
  const scale = Math.max(scaleMax, 1e-9)
  // Average the mapped validation values at shared geometric vertices so the
  // surface field reads smoothly instead of showing per-facet steps.
  const key = (i: number) =>
    `${Math.round(pos.getX(i) * 10000)},${Math.round(pos.getY(i) * 10000)},${Math.round(pos.getZ(i) * 10000)}`
  const sums = new Map<string, { sum: number; count: number }>()
  for (let f = 0; f < faces; f++) {
    for (let k = 0; k < 3; k++) {
      const kx = key(f * 3 + k)
      const entry = sums.get(kx)
      if (entry) {
        entry.sum += faceValues[f]
        entry.count += 1
      } else {
        sums.set(kx, { sum: faceValues[f], count: 1 })
      }
    }
  }
  for (let f = 0; f < faces; f++) {
    for (let k = 0; k < 3; k++) {
      const i = f * 3 + k
      const entry = sums.get(key(i))
      const value = entry ? entry.sum / entry.count : faceValues[f]
      const t = Math.max(0, Math.min(1, value / scale))
      const [r, g, b] = topologyColorRGB(t)
      colors[i * 3] = r / 255
      colors[i * 3 + 1] = g / 255
      colors[i * 3 + 2] = b / 255
    }
  }
  const out = geometry.clone()
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  out.computeVertexNormals()
  return out
}
