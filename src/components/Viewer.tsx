import { Suspense, useMemo } from 'react'
import * as THREE from 'three'
import { Canvas, type ThreeEvent } from '@react-three/fiber'
import { Bounds, Center, OrbitControls } from '@react-three/drei'
import type { MeshSelectionMode } from '../lib/mesh'

export interface ViewerPart {
  id: string
  name?: string
  geometry: THREE.BufferGeometry
}

export interface PickedFeature {
  partId: string
  partName: string
  type: MeshSelectionMode
  triangleIndex: number | null
  elementId: number | null
  coordinates: [number, number, number]
  vertices?: Array<[number, number, number]>
  edges?: Array<[[number, number, number], [number, number, number]]>
  areaMm2?: number
}

interface ViewerProps {
  geometry: THREE.BufferGeometry | null
  parts?: ViewerPart[]
  flowGeometry?: THREE.BufferGeometry | null
  overlay?: boolean
  cutaway?: boolean
  planeY?: number
  dark?: boolean
  compact?: boolean
  selectionMode?: MeshSelectionMode
  selectedPartId?: string | null
  selection?: PickedFeature | null
  onPick?: (pick: PickedFeature | null) => void
}

function toVec(array: ArrayLike<number>, index: number): THREE.Vector3 {
  return new THREE.Vector3(array[index * 3], array[index * 3 + 1], array[index * 3 + 2])
}

function distanceToSegment(point: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): { distance: number; closest: THREE.Vector3 } {
  const ab = b.clone().sub(a)
  const t = Math.max(0, Math.min(1, point.clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-20)))
  const closest = a.clone().addScaledVector(ab, t)
  return { distance: closest.distanceTo(point), closest }
}

function pickTriangleFeature(
  part: ViewerPart,
  partName: string,
  triangleIndex: number,
  localPoint: THREE.Vector3,
  mode: MeshSelectionMode,
): PickedFeature | null {
  const geometry = part.geometry
  const pos = geometry.getAttribute('position')
  const index = geometry.index
  if (triangleIndex < 0 || !pos) return null
  const ids = index
    ? [index.getX(triangleIndex * 3), index.getX(triangleIndex * 3 + 1), index.getX(triangleIndex * 3 + 2)]
    : [triangleIndex * 3, triangleIndex * 3 + 1, triangleIndex * 3 + 2]
  if (ids.some((id) => id >= pos.count)) return null
  const points = ids.map((id) => toVec(pos.array, id)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]
  const edges: Array<[THREE.Vector3, THREE.Vector3]> = [
    [points[0], points[1]],
    [points[1], points[2]],
    [points[2], points[0]],
  ]
  const area = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).length() / 2
  if (mode === 'body') {
    return {
      partId: part.id,
      partName,
      type: 'body',
      triangleIndex,
      elementId: triangleIndex + 1,
      coordinates: [localPoint.x, localPoint.y, localPoint.z],
      areaMm2: area,
    }
  }
  if (mode === 'vertex') {
    let best = 0
    for (let i = 1; i < 3; i++) if (points[i].distanceTo(localPoint) < points[best].distanceTo(localPoint)) best = i
    const p = points[best]
    return {
      partId: part.id,
      partName,
      type: 'vertex',
      triangleIndex,
      elementId: triangleIndex + 1,
      coordinates: [p.x, p.y, p.z],
      vertices: [[p.x, p.y, p.z]],
    }
  }
  if (mode === 'edge') {
    let best = 0
    let bestDist = Infinity
    let bestClosest = localPoint
    edges.forEach(([a, b], i) => {
      const d = distanceToSegment(localPoint, a, b)
      if (d.distance < bestDist) {
        bestDist = d.distance
        best = i
        bestClosest = d.closest
      }
    })
    const [a, b] = edges[best]
    return {
      partId: part.id,
      partName,
      type: 'edge',
      triangleIndex,
      elementId: triangleIndex + 1,
      coordinates: [bestClosest.x, bestClosest.y, bestClosest.z],
      vertices: [
        [a.x, a.y, a.z],
        [b.x, b.y, b.z],
      ],
      edges: [[[a.x, a.y, a.z], [b.x, b.y, b.z]]],
    }
  }
  const centroid = points[0].clone().add(points[1]).add(points[2]).multiplyScalar(1 / 3)
  return {
    partId: part.id,
    partName,
    type: 'face',
    triangleIndex,
    elementId: triangleIndex + 1,
    coordinates: [centroid.x, centroid.y, centroid.z],
    vertices: points.map((p) => [p.x, p.y, p.z] as [number, number, number]),
    areaMm2: area,
  }
}

function SelectionHighlight({ selection, markerRadius }: { selection: PickedFeature; markerRadius: number }) {
  if (selection.type === 'vertex' && selection.vertices?.length) {
    const [x, y, z] = selection.vertices[0]
    return (
      <mesh position={[x, y, z]}>
        <sphereGeometry args={[markerRadius, 20, 20]} />
        <meshBasicMaterial color="#ff8a3d" depthTest={false} transparent opacity={0.95} />
      </mesh>
    )
  }
  if (selection.type === 'edge' && selection.edges?.length) {
    const [[a, b]] = selection.edges
    const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)])
    return (
      <>
        <lineSegments geometry={geometry}>
          <lineBasicMaterial color="#ff8a3d" depthTest={false} />
        </lineSegments>
        <mesh position={a}>
          <sphereGeometry args={[markerRadius * 0.72, 14, 14]} />
          <meshBasicMaterial color="#ff8a3d" depthTest={false} />
        </mesh>
        <mesh position={b}>
          <sphereGeometry args={[markerRadius * 0.72, 14, 14]} />
          <meshBasicMaterial color="#ff8a3d" depthTest={false} />
        </mesh>
      </>
    )
  }
  if (selection.type === 'face' && selection.vertices?.length === 3) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(selection.vertices.flat(), 3))
    geometry.setIndex([0, 1, 2])
    geometry.computeVertexNormals()
    return (
      <mesh geometry={geometry}>
        <meshBasicMaterial color="#ff8a3d" transparent opacity={0.7} side={THREE.DoubleSide} depthTest={false} />
      </mesh>
    )
  }
  return null
}

export function Viewer({
  geometry,
  parts,
  flowGeometry,
  overlay = false,
  cutaway = false,
  planeY = 0,
  dark = false,
  compact = false,
  selectionMode,
  selectedPartId,
  selection,
  onPick,
}: ViewerProps) {
  const clipPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, -1, 0), planeY), [planeY])
  const clippingPlanes = cutaway && !compact ? [clipPlane] : []
  const displayParts = useMemo<ViewerPart[]>(() => {
    if (parts && parts.length) return parts
    return geometry ? [{ id: 'combined', geometry }] : []
  }, [parts, geometry])
  const showFlowOverlay = overlay && !!flowGeometry && !compact
  const markerRadius = useMemo(() => {
    const source = geometry ?? displayParts[0]?.geometry
    if (!source) return 0.5
    source.computeBoundingBox()
    const box = source.boundingBox
    if (!box) return 0.5
    const diagonal = box.max.clone().sub(box.min).length()
    return Math.max(0.12, diagonal * 0.007)
  }, [geometry, displayParts])

  const handlePick = (part: ViewerPart, partName: string, event: ThreeEvent<PointerEvent>) => {
    if (!onPick) return
    event.stopPropagation()
    if (event.faceIndex === undefined || event.faceIndex === null) return
    const local = event.object.worldToLocal(event.point.clone())
    const feature = pickTriangleFeature(part, partName, event.faceIndex, local, selectionMode ?? 'body')
    onPick(feature)
  }

  return (
    <Canvas
      className="stage-canvas"
      flat
      dpr={[1, 2]}
      gl={{ antialias: true, localClippingEnabled: true, alpha: true, preserveDrawingBuffer: false }}
      camera={{ fov: compact ? 27 : 34, near: 0.05, far: 12000, position: [3, 2.2, 4] }}
      onCreated={({ gl }) => {
        gl.localClippingEnabled = true
        gl.setClearColor(dark ? '#0d141a' : '#000000', dark ? 1 : 0)
      }}
    >
      <Suspense fallback={null}>
        <directionalLight position={[4, 7, 5]} intensity={2.5} />
        <directionalLight position={[-5, -2, -4]} intensity={0.8} color="#dfe9ff" />
        <directionalLight position={[2, -3, 4]} intensity={0.45} color="#ffe3c2" />
        <ambientLight intensity={0.35} />
        {displayParts.length > 0 && (
          <Bounds fit clip observe margin={compact ? 1.36 : 1.18}>
            <Center>
              {showFlowOverlay && flowGeometry ? (
                <mesh geometry={flowGeometry}>
                  <meshStandardMaterial vertexColors color="#ffffff" metalness={0.18} roughness={0.42} side={THREE.DoubleSide} clippingPlanes={clippingPlanes} clipShadows={false} />
                </mesh>
              ) : (
                displayParts.map((part) => {
                  const isSelected = selectedPartId === part.id && (selectionMode === 'body' || !selection)
                  const vertexColors = !!part.geometry.getAttribute('color')
                  return (
                    <mesh key={part.id} geometry={part.geometry} onPointerDown={(event) => handlePick(part, part.name ?? part.id, event)}>
                      <meshStandardMaterial
                        key={vertexColors ? 'colored' : isSelected ? 'selected' : 'plain'}
                        vertexColors={vertexColors}
                        color={vertexColors ? '#ffffff' : isSelected ? '#d5a06d' : '#8d9ba2'}
                        metalness={vertexColors ? 0.16 : isSelected ? 0.22 : 0.32}
                        roughness={vertexColors ? 0.44 : isSelected ? 0.4 : 0.46}
                        side={THREE.DoubleSide}
                        clippingPlanes={clippingPlanes}
                        clipShadows={false}
                      />
                    </mesh>
                  )
                })
              )}
              {selection && <SelectionHighlight selection={selection} markerRadius={markerRadius} />}
            </Center>
          </Bounds>
        )}
        <OrbitControls makeDefault enableDamping dampingFactor={0.08} rotateSpeed={0.65} zoomSpeed={0.75} panSpeed={0.7} />
      </Suspense>
    </Canvas>
  )
}
