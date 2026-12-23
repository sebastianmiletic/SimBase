import { Suspense, useMemo } from 'react'
import * as THREE from 'three'
import { Canvas } from '@react-three/fiber'
import { Bounds, Center, OrbitControls } from '@react-three/drei'

interface ViewerProps {
  geometry: THREE.BufferGeometry | null
  flowGeometry?: THREE.BufferGeometry | null
  overlay?: boolean
  cutaway?: boolean
  planeY?: number
  dark?: boolean
  compact?: boolean
}

export function Viewer({ geometry, flowGeometry, overlay = false, cutaway = false, planeY = 0, dark = false, compact = false }: ViewerProps) {
  const clipPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, -1, 0), planeY), [planeY])
  const activeGeometry = geometry
  const clippingPlanes = cutaway && !compact ? [clipPlane] : []
  return (
    <Canvas
      dpr={[1, 2]}
      gl={{ antialias: true, localClippingEnabled: true, alpha: false }}
      camera={{ fov: compact ? 32 : 34, near: 0.05, far: 6000, position: [3, 2.2, 4] }}
      onCreated={({ gl }) => {
        gl.localClippingEnabled = true
        gl.setClearColor(dark ? '#0d141a' : '#edf0ed', 1)
      }}
    >
      <Suspense fallback={null}>
        {!compact && (
          <>
            <directionalLight position={[4, 7, 5]} intensity={2.5} />
            <directionalLight position={[-5, -2, -4]} intensity={0.8} color="#dfe9ff" />
            <directionalLight position={[2, -3, 4]} intensity={0.45} color="#ffe3c2" />
            <ambientLight intensity={0.35} />
          </>
        )}
        {compact && (
          <>
            <directionalLight position={[4, 7, 5]} intensity={2.8} />
            <directionalLight position={[-4, -2, -3]} intensity={1.1} />
            <ambientLight intensity={0.35} />
          </>
        )}
        {activeGeometry && (
          <Bounds fit clip observe margin={compact ? 1.1 : 1.16}>
            <Center>
              <mesh geometry={overlay && flowGeometry ? flowGeometry : activeGeometry} castShadow>
                <meshStandardMaterial
                  vertexColors={overlay && !!flowGeometry}
                  color={overlay && flowGeometry ? '#ffffff' : '#8d9ba2'}
                  metalness={overlay ? 0.18 : 0.32}
                  roughness={overlay ? 0.42 : 0.46}
                  side={THREE.DoubleSide}
                  clippingPlanes={clippingPlanes}
                  clipShadows={false}
                />
              </mesh>
            </Center>
          </Bounds>
        )}
        <OrbitControls makeDefault enableDamping dampingFactor={0.08} rotateSpeed={0.65} zoomSpeed={0.75} panSpeed={0.7} />
      </Suspense>
    </Canvas>
  )
}
