import * as THREE from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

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

export interface LoadedModel {
  name: string
  format: 'stl' | 'obj'
  geometry: THREE.BufferGeometry
  stats: MeshStats
}

export async function parseModelBuffer(buffer: ArrayBuffer, name: string): Promise<LoadedModel> {
  const lower = name.toLowerCase()
  let geometry: THREE.BufferGeometry
  let format: 'stl' | 'obj'
  if (lower.endsWith('.obj')) {
    format = 'obj'
    const text = new TextDecoder().decode(buffer)
    const group = new OBJLoader().parse(text)
    group.updateMatrixWorld(true)
    const parts: THREE.BufferGeometry[] = []
    group.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (mesh.isMesh && mesh.geometry) {
        let g = mesh.geometry.clone()
        g.applyMatrix4(mesh.matrixWorld)
        g = positionOnly(g)
        parts.push(g)
      }
    })
    if (!parts.length) throw new Error('OBJ contained no mesh geometry.')
    const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false)
    if (!merged) throw new Error('Could not merge OBJ meshes.')
    geometry = merged
  } else {
    format = 'stl'
    const loader = new STLLoader()
    const parsed = loader.parse(buffer)
    geometry = positionOnly(parsed)
  }
  geometry.computeVertexNormals()
  const stats = computeStats(geometry)
  if (!Number.isFinite(stats.volumeMm3) || stats.triangles === 0) {
    throw new Error('No usable triangles were found in the file.')
  }
  return { name, format, geometry, stats }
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
