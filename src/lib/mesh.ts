import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js'
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export type ModelFormat = 'stl' | 'obj' | 'ply' | '3mf' | 'gltf' | 'glb' | 'step' | 'stp' | 'iges' | 'igs'
export type MeshSelectionMode = 'body' | 'face' | 'edge' | 'vertex'

export interface MeshStats {
  triangles: number
  vertices: number
  size: { x: number; y: number; z: number }
  min: { x: number; y: number; z: number }
  max: { x: number; y: number; z: number }
  center: { x: number; y: number; z: number }
  volumeMm3: number
  areaMm2: number
  estimated: boolean
}

export interface MeshDiagnostics {
  boundaryEdges: number
  nonManifoldEdges: number
  degenerateTriangles: number
  shells: number
  watertight: boolean
  minEdgeMm: number
  maxEdgeMm: number
}

export interface ModelComponent {
  id: string
  name: string
  geometry: THREE.BufferGeometry
  stats: MeshStats
  diagnostics: MeshDiagnostics
}

export interface LoadedModel {
  name: string
  format: ModelFormat
  components: ModelComponent[]
  geometry: THREE.BufferGeometry
  stats: MeshStats
  diagnostics: MeshDiagnostics
  sourceBytes: number
  units: 'mm'
}

function positionOnly(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const source = geometry.index ? geometry.toNonIndexed() : geometry
  const out = new THREE.BufferGeometry()
  const pos = source.getAttribute('position')
  out.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(pos.array), 3))
  out.computeVertexNormals()
  return out
}

export function computeStats(geometry: THREE.BufferGeometry): MeshStats {
  const pos = geometry.getAttribute('position')
  const index = geometry.index
  const triCount = index ? index.count / 3 : pos.count / 3
  geometry.computeBoundingBox()
  const box = geometry.boundingBox!
  const min = { x: box.min.x, y: box.min.y, z: box.min.z }
  const max = { x: box.max.x, y: box.max.y, z: box.max.z }
  let volume = 0
  let area = 0
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const cross = new THREE.Vector3()
  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    a.fromBufferAttribute(pos, i0)
    b.fromBufferAttribute(pos, i1)
    c.fromBufferAttribute(pos, i2)
    ab.subVectors(b, a)
    ac.subVectors(c, a)
    cross.crossVectors(ab, ac)
    area += cross.length() * 0.5
    volume += a.dot(new THREE.Vector3().crossVectors(b, c)) / 6
  }
  return {
    triangles: Math.round(triCount),
    vertices: pos.count,
    size: { x: max.x - min.x, y: max.y - min.y, z: max.z - min.z },
    min,
    max,
    center: { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 },
    volumeMm3: Math.abs(volume),
    areaMm2: area,
    estimated: true,
  }
}

function positionKey(x: number, y: number, z: number, q = 10000): string {
  return `${Math.round(x * q)},${Math.round(y * q)},${Math.round(z * q)}`
}

function buildTopology(geometry: THREE.BufferGeometry) {
  const pos = geometry.getAttribute('position')
  const index = geometry.index
  const triCount = Math.floor((index ? index.count : pos.count) / 3)
  const weld = new Map<string, number>()
  const vertexIds = new Int32Array(triCount * 3)
  const idsByTri = new Int32Array(triCount * 3)
  let nextId = 0
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = index ? index.getX(t * 3 + k) : t * 3 + k
      const key = positionKey(pos.getX(vi), pos.getY(vi), pos.getZ(vi))
      let id = weld.get(key)
      if (id === undefined) {
        id = nextId++
        weld.set(key, id)
      }
      vertexIds[t * 3 + k] = id
      idsByTri[t * 3 + k] = vi
    }
  }
  return { triCount, vertexIds, idsByTri, weldedVertices: nextId }
}

export function computeDiagnostics(geometry: THREE.BufferGeometry): MeshDiagnostics {
  const { triCount, vertexIds } = buildTopology(geometry)
  const edges = new Map<string, { count: number; first: number }>()
  const parent = new Int32Array(Math.max(1, triCount))
  for (let i = 0; i < parent.length; i++) parent[i] = i
  const find = (x: number): number => {
    let a = x
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]]
      a = parent[a]
    }
    return a
  }
  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[rb] = ra
  }
  let degenerate = 0
  let minEdge = Infinity
  let maxEdge = 0
  for (let t = 0; t < triCount; t++) {
    const a = vertexIds[t * 3]
    const b = vertexIds[t * 3 + 1]
    const c = vertexIds[t * 3 + 2]
    if (a === b || b === c || c === a) {
      degenerate++
      continue
    }
    const triEdges: Array<[number, number]> = [
      [Math.min(a, b), Math.max(a, b)],
      [Math.min(b, c), Math.max(b, c)],
      [Math.min(c, a), Math.max(c, a)],
    ]
    for (const [u, v] of triEdges) {
      const key = `${u}_${v}`
      const rec = edges.get(key)
      if (rec) {
        rec.count++
        union(t, rec.first)
      } else {
        edges.set(key, { count: 1, first: t })
      }
    }
  }
  let boundaryEdges = 0
  let nonManifoldEdges = 0
  for (const { count } of edges.values()) {
    if (count === 1) boundaryEdges++
    else if (count > 2) nonManifoldEdges++
  }
  const pos = geometry.getAttribute('position')
  const index = geometry.index
  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    const a = new THREE.Vector3().fromBufferAttribute(pos, i0)
    const b = new THREE.Vector3().fromBufferAttribute(pos, i1)
    const c = new THREE.Vector3().fromBufferAttribute(pos, i2)
    const d = Math.min(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a))
    if (d < minEdge) minEdge = d
    const d2 = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a))
    if (d2 > maxEdge) maxEdge = d2
  }
  const roots = new Set<number>()
  for (let t = 0; t < triCount; t++) roots.add(find(t))
  return {
    boundaryEdges,
    nonManifoldEdges,
    degenerateTriangles: degenerate,
    shells: roots.size,
    watertight: boundaryEdges === 0 && nonManifoldEdges === 0 && degenerate === 0,
    minEdgeMm: Number.isFinite(minEdge) ? minEdge : 0,
    maxEdgeMm: maxEdge,
  }
}

export function weldAndCleanGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const { triCount, idsByTri } = buildTopology(geometry)
  const pos = geometry.getAttribute('position')
  const weld = new Map<string, number>()
  const vertices: number[] = []
  const out: number[] = []
  const getIndex = (vi: number) => {
    const key = positionKey(pos.getX(vi), pos.getY(vi), pos.getZ(vi))
    let id = weld.get(key)
    if (id === undefined) {
      id = vertices.length / 3
      vertices.push(pos.getX(vi), pos.getY(vi), pos.getZ(vi))
      weld.set(key, id)
    }
    return id
  }
  for (let t = 0; t < triCount; t++) {
    const i0 = idsByTri[t * 3]
    const i1 = idsByTri[t * 3 + 1]
    const i2 = idsByTri[t * 3 + 2]
    const a = getIndex(i0)
    const b = getIndex(i1)
    const c = getIndex(i2)
    if (a === b || b === c || c === a) continue
    const ax = vertices[a * 3], ay = vertices[a * 3 + 1], az = vertices[a * 3 + 2]
    const bx = vertices[b * 3], by = vertices[b * 3 + 1], bz = vertices[b * 3 + 2]
    const cx = vertices[c * 3], cy = vertices[c * 3 + 1], cz = vertices[c * 3 + 2]
    const abx = bx - ax, aby = by - ay, abz = bz - az
    const acx = cx - ax, acy = cy - ay, acz = cz - az
    const nx = aby * acz - abz * acy
    const ny = abz * acx - abx * acz
    const nz = abx * acy - aby * acx
    if (nx * nx + ny * ny + nz * nz < 1e-18) continue
    out.push(ax, ay, az, bx, by, bz, cx, cy, cz)
  }
  const cleaned = new THREE.BufferGeometry()
  cleaned.setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
  cleaned.computeVertexNormals()
  cleaned.computeBoundingBox()
  cleaned.computeBoundingSphere()
  return cleaned
}

function meshesFromObject(root: THREE.Object3D): Array<{ name: string; geometry: THREE.BufferGeometry }> {
  root.updateMatrixWorld(true)
  const result: Array<{ name: string; geometry: THREE.BufferGeometry }> = []
  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    let g = mesh.geometry.clone()
    g.applyMatrix4(mesh.matrixWorld)
    g = positionOnly(g)
    result.push({ name: mesh.name || object.name || `Body ${String(result.length + 1).padStart(2, '0')}`, geometry: g })
  })
  return result
}

function makeComponents(items: Array<{ name: string; geometry: THREE.BufferGeometry }>): ModelComponent[] {
  const usedNames = new Map<string, number>()
  return items.map((item, i) => {
    const pos = item.geometry.getAttribute('position')
    if (!pos || pos.count < 3) throw new Error(`Component ${i + 1} has no triangles.`)
    let name = (item.name || `Body ${i + 1}`).trim().replace(/\s+/g, ' ') || `Body ${i + 1}`
    const count = (usedNames.get(name) ?? 0) + 1
    usedNames.set(name, count)
    if (count > 1) name = `${name} ${count}`
    return {
      id: `body-${String(i + 1).padStart(2, '0')}`,
      name,
      geometry: item.geometry,
      stats: computeStats(item.geometry),
      diagnostics: computeDiagnostics(item.geometry),
    }
  })
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ''
}

async function parseCad(buffer: ArrayBuffer, format: string): Promise<Array<{ name: string; geometry: THREE.BufferGeometry }>> {
  const [occtModule, wasmModule] = await Promise.all([
    import('occt-import-js'),
    import('occt-import-js/dist/occt-import-js.wasm?url'),
  ])
  const occt = await occtModule.default({ locateFile: () => wasmModule.default })
  const params = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.25 }
  const result = format === 'step' || format === 'stp' ? occt.ReadStepFile(new Uint8Array(buffer), params) : occt.ReadIgesFile(new Uint8Array(buffer), params)
  if (!result.success || !result.meshes?.length) throw new Error(`${format.toUpperCase()} import failed — the CAD kernel returned no tessellated bodies.`)
  const items: Array<{ name: string; geometry: THREE.BufferGeometry }> = []
  result.meshes.forEach((mesh, i) => {
    const positions = mesh.attributes?.position?.array
    const indices = mesh.index?.array
    if (!positions || positions.length < 9) return
    const geo = new THREE.BufferGeometry()
    const pos = new Float32Array(positions)
    if (indices && indices.length) {
      const nonIndexed = new Float32Array(indices.length * 3)
      for (let k = 0; k < indices.length; k++) {
        nonIndexed[k * 3] = pos[indices[k] * 3]
        nonIndexed[k * 3 + 1] = pos[indices[k] * 3 + 1]
        nonIndexed[k * 3 + 2] = pos[indices[k] * 3 + 2]
      }
      geo.setAttribute('position', new THREE.Float32BufferAttribute(nonIndexed, 3))
    } else {
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    }
    geo.computeVertexNormals()
    items.push({ name: mesh.name || `Body ${String(i + 1).padStart(2, '0')}`, geometry: geo })
  })
  return items
}

async function parseIntoItems(buffer: ArrayBuffer, name: string, format: ModelFormat): Promise<Array<{ name: string; geometry: THREE.BufferGeometry }>> {
  if (format === 'stl') {
    const geometry = positionOnly(new STLLoader().parse(buffer))
    return [{ name, geometry }]
  }
  if (format === 'obj') {
    const group = new OBJLoader().parse(new TextDecoder().decode(buffer))
    return meshesFromObject(group)
  }
  if (format === 'ply') {
    const geometry = positionOnly(new PLYLoader().parse(buffer))
    return [{ name, geometry }]
  }
  if (format === '3mf') {
    const group = new ThreeMFLoader().parse(buffer)
    return meshesFromObject(group)
  }
  if (format === 'gltf' || format === 'glb') {
    const loader = new GLTFLoader()
    const gltf = await loader.parseAsync(buffer, '')
    return meshesFromObject(gltf.scene)
  }
  if (format === 'step' || format === 'stp' || format === 'iges' || format === 'igs') {
    return parseCad(buffer, format)
  }
  throw new Error(`Unsupported format .${format}`)
}

export async function parseModelBuffer(buffer: ArrayBuffer, name: string): Promise<LoadedModel> {
  const format = extensionOf(name) as ModelFormat
  const supported: ModelFormat[] = ['stl', 'obj', 'ply', '3mf', 'gltf', 'glb', 'step', 'stp', 'iges', 'igs']
  if (!supported.includes(format)) throw new Error(`Unsupported file format .${format || '?'}. Supported: STL, OBJ, PLY, 3MF, GLTF, GLB, STEP, IGES.`)
  const items = await parseIntoItems(buffer, name, format)
  if (!items.length) throw new Error('No mesh geometry was found in the file.')
  const components = makeComponents(items)
  const combined = components.length === 1 ? components[0].geometry : mergeGeometries(components.map((c) => c.geometry), false)
  if (!combined) throw new Error('Could not combine imported components.')
  const stats = computeStats(combined)
  if (!Number.isFinite(stats.volumeMm3) || stats.triangles === 0) throw new Error('No usable triangles were found in the file.')
  return {
    name,
    format,
    components,
    geometry: combined,
    stats,
    diagnostics: computeDiagnostics(combined),
    sourceBytes: buffer.byteLength,
    units: 'mm',
  }
}

export function summarizeDiagnostics(diagnostics: MeshDiagnostics): string {
  if (diagnostics.watertight) return 'watertight · closed shells'
  const bits = []
  if (diagnostics.boundaryEdges) bits.push(`${diagnostics.boundaryEdges} boundary edges`)
  if (diagnostics.nonManifoldEdges) bits.push(`${diagnostics.nonManifoldEdges} non-manifold edges`)
  if (diagnostics.degenerateTriangles) bits.push(`${diagnostics.degenerateTriangles} degenerate triangles`)
  return bits.join(' · ') || 'closed shell'
}

export async function loadSampleModel(url: string, name = 'demo-nozzle.stl'): Promise<LoadedModel> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load sample (${response.status}).`)
  const buffer = await response.arrayBuffer()
  return parseModelBuffer(buffer, name)
}

export function meshMassGrams(volumeMm3: number, densityGCm3: number): number {
  return (volumeMm3 / 1000) * densityGCm3
}

export function rebuildModelComponents(model: LoadedModel, changed: ModelComponent[]): LoadedModel {
  const combined = changed.length === 1 ? changed[0].geometry : mergeGeometries(changed.map((c) => c.geometry), false)
  if (!combined) return model
  return {
    ...model,
    components: changed,
    geometry: combined,
    stats: computeStats(combined),
    diagnostics: computeDiagnostics(combined),
  }
}

export function repairModelComponents(model: LoadedModel): LoadedModel {
  const repaired: ModelComponent[] = model.components.map((component) => {
    const geometry = weldAndCleanGeometry(component.geometry)
    return { ...component, geometry, stats: computeStats(geometry), diagnostics: computeDiagnostics(geometry) }
  })
  return rebuildModelComponents(model, repaired)
}
