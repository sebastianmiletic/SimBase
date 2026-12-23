import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { effectiveYield, type Material } from './materials'

export interface BracketInput {
  loadN: number
  lengthMm: number
  widthMm: number
  targetSF: number
  material: Material
}

export interface BracketCandidate {
  id: string
  ribs: number
  ribThicknessMm: number
  ribHeightMm: number
  baseThicknessMm: number
  volumeMm3: number
  massG: number
  secondMomentMm4: number
  extremeFiberMm: number
  stressMPa: number
  deflectionMm: number
  stiffnessNmm: number
  safetyFactor: number
  feasible: boolean
  materialId: string
}

const BASE_THICKNESS = 4

export function evaluateBracket(input: BracketInput, ribs: number, ribThicknessMm: number, ribHeightMm: number, baseThicknessMm = BASE_THICKNESS): BracketCandidate {
  const { loadN, lengthMm, widthMm, targetSF, material } = input
  const W = widthMm
  const tb = baseThicknessMm
  const tr = ribThicknessMm
  const hr = ribHeightMm
  const Ab = W * tb
  const zb = tb / 2
  const Ar = ribs * tr * hr
  const zr = tb + hr / 2
  const A = Ab + Ar
  const zbar = (Ab * zb + Ar * zr) / A
  const I = W * tb ** 3 / 12 + Ab * (zbar - zb) ** 2 + ribs * (tr * hr ** 3 / 12 + Ar * (zr - zbar) ** 2)
  const c = Math.max(zbar, tb + hr - zbar)
  const M = loadN * lengthMm
  const stress = (M * c) / I
  const E = material.E_GPa * 1000
  const deflection = (loadN * lengthMm ** 3) / (3 * E * I)
  const volume = A * lengthMm
  const massG = (volume / 1000) * material.densityGCm3
  const sf = effectiveYield(material) / Math.max(stress, 1e-9)
  return {
    id: `${material.id}-n${ribs}-t${ribThicknessMm.toFixed(1)}-h${ribHeightMm.toFixed(0)}`,
    ribs,
    ribThicknessMm,
    ribHeightMm,
    baseThicknessMm,
    volumeMm3: volume,
    massG,
    secondMomentMm4: I,
    extremeFiberMm: c,
    stressMPa: stress,
    deflectionMm: deflection,
    stiffnessNmm: deflection > 0 ? loadN / deflection : 0,
    safetyFactor: sf,
    feasible: sf >= targetSF,
    materialId: material.id,
  }
}

export function generateBracketCandidates(input: BracketInput, limit = 6): BracketCandidate[] {
  const all: BracketCandidate[] = []
  for (let ribs = 3; ribs <= 8; ribs++) {
    for (let t = 1.2; t <= 5.41; t += 0.6) {
      for (let h = 10; h <= 50.01; h += 2.5) {
        all.push(evaluateBracket(input, ribs, Number(t.toFixed(1)), h))
      }
    }
  }
  const feasible = all.filter((c) => c.feasible).sort((a, b) => a.massG - b.massG)
  const unique: BracketCandidate[] = []
  const seen = new Set<string>()
  for (const c of feasible) {
    const key = `${c.ribs}-${c.ribThicknessMm.toFixed(1)}-${c.ribHeightMm.toFixed(0)}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(c)
    if (unique.length >= limit) break
  }
  if (unique.length) return unique
  return all.sort((a, b) => b.safetyFactor - a.safetyFactor).slice(0, limit)
}

function translateBox(geometry: THREE.BufferGeometry, x: number, y: number, z: number): THREE.BufferGeometry {
  geometry.translate(x, y, z)
  return geometry
}

export function buildBracketGeometry(candidate: BracketCandidate, lengthMm: number, widthMm: number): THREE.BufferGeometry {
  const { ribs, ribThicknessMm: tr, ribHeightMm: hr, baseThicknessMm: tb } = candidate
  const parts: THREE.BufferGeometry[] = []
  parts.push(translateBox(new THREE.BoxGeometry(lengthMm, widthMm, tb), lengthMm / 2, widthMm / 2, tb / 2))
  for (let i = 0; i < ribs; i++) {
    const y = ((i + 1) * widthMm) / (ribs + 1)
    parts.push(translateBox(new THREE.BoxGeometry(lengthMm, tr, hr), lengthMm / 2, y, tb + hr / 2))
  }
  const merged = mergeGeometries(parts, false)
  if (!merged) throw new Error('Could not build bracket geometry.')
  merged.computeVertexNormals()
  return merged
}

export function geometryToAsciiStl(geometry: THREE.BufferGeometry, name = 'simbase_generative_bracket'): string {
  const pos = geometry.getAttribute('position')
  const index = geometry.index
  const triCount = index ? index.count / 3 : pos.count / 3
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const n = new THREE.Vector3()
  const lines = [`solid ${name}`]
  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    a.fromBufferAttribute(pos, i0)
    b.fromBufferAttribute(pos, i1)
    c.fromBufferAttribute(pos, i2)
    n.subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize()
    lines.push(`  facet normal ${n.x.toExponential(6)} ${n.y.toExponential(6)} ${n.z.toExponential(6)}`)
    lines.push('    outer loop')
    for (const v of [a, b, c]) lines.push(`      vertex ${v.x.toExponential(6)} ${v.y.toExponential(6)} ${v.z.toExponential(6)}`)
    lines.push('    endloop', '  endfacet')
  }
  lines.push(`endsolid ${name}`, '')
  return lines.join('\n')
}

export function downloadText(filename: string, text: string, mime = 'text/plain') {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}
