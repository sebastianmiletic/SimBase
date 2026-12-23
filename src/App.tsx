import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import {
  Box,
  Check,
  ChevronRight,
  Download,
  Droplets,
  Eye,
  EyeOff,
  FileBox,
  Focus,
  FlaskConical,
  Gauge,
  Info,
  Layers,
  Play,
  Ruler,
  Scale,
  Scissors,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Upload,
  Waves,
  Wind,
} from 'lucide-react'
import { Viewer, type PickedFeature, type ViewerPart } from './components/Viewer'
import { FlowField } from './components/FlowField'
import { loadSampleModel, parseModelBuffer, meshMassGrams, repairModelComponents, summarizeDiagnostics, type LoadedModel, type MeshSelectionMode } from './lib/mesh'
import {
  butaneProps,
  burnTimeMinForMass,
  liquidVolumeMl,
  massFlowGMin,
  orificeTable,
  poiseuillePressurePa,
  reynoldsPipe,
  roperFlameHeightMm,
  thinWallVessel,
  velocityPipeMmS,
} from './lib/butane'
import { effectiveUltimate, effectiveYield, MATERIALS, MATERIAL_BY_ID } from './lib/materials'
import { buildFlowColoredGeometry, runAxisymmetricFlow, type FlowAxis, type FlowResult } from './lib/flow'
import { buildColoredTopologyGeometry, downloadTopologyStl, runTopologyDesign, type TopologyColorMode, type TopologyResult } from './lib/topology'

type Tab = 'model' | 'flow' | 'strength' | 'generative'
type GridKey = 'draft' | 'balanced' | 'fine'

const GRIDS: Record<GridKey, { nr: number; nz: number; label: string }> = {
  draft: { nr: 36, nz: 84, label: 'Draft' },
  balanced: { nr: 44, nz: 104, label: 'Balanced' },
  fine: { nr: 56, nz: 132, label: 'Fine' },
}

const TOPO_GRIDS: Record<GridKey, { nelx: number; label: string }> = {
  draft: { nelx: 36, label: 'Coarse' },
  balanced: { nelx: 48, label: 'Standard' },
  fine: { nelx: 64, label: 'Fine' },
}

const SECTIONS: Array<{ id: Tab; no: string; label: string; icon: typeof Box }> = [
  { id: 'model', no: '01', label: 'Geometry', icon: Box },
  { id: 'flow', no: '02', label: 'Laminar flow', icon: Waves },
  { id: 'strength', no: '03', label: 'Strength', icon: ShieldCheck },
  { id: 'generative', no: '04', label: 'Generative', icon: Sparkles },
]

const PAGE_META: Record<Tab, { kicker: string; title: string; description: string }> = {
  model: {
    kicker: '01 / GEOMETRY',
    title: 'Model in. Understand its envelope.',
    description: 'Import STL, OBJ, PLY, 3MF, GLTF/GLB, STEP or IGES. Inspect bodies, mesh health, volume and mass; select mesh elements and prepare the axisymmetric flow slice.',
  },
  flow: {
    kicker: '02 / LAMINAR FLOW',
    title: 'Flow through the bore.',
    description: 'Incompressible Darcy flow on the extracted axisymmetric channel, with local Hagen–Poiseuille permeability and a butane-vapour property model.',
  },
  strength: {
    kicker: '03 / STRENGTH',
    title: 'Containment before confidence.',
    description: 'Screen pressure-vessel stress, effective material strength and a tensile coupon against your selected printed or metal variant.',
  },
  generative: {
    kicker: '04 / GENERATIVE · ANTON NARROW-BAND',
    title: 'Only where the load path needs it.',
    description: 'Anton-style narrow-band topology optimisation. Minimise compliance, colour the design by density or stress, export STL.',
  },
}

const fmt = (value: number, digits = 2) => {
  if (!Number.isFinite(value)) return '—'
  if (value !== 0 && (Math.abs(value) < 0.001 || Math.abs(value) >= 100000)) return value.toExponential(digits)
  return value.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 })
}

const fmtInt = (value: number) => Math.round(value).toLocaleString('en-US')

function Metric({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="metric">
      <span className="metric-label">{label}</span>
      <span className={`metric-value ${tone ?? ''}`}>{value}</span>
      {hint && <span className="metric-hint">{hint}</span>}
    </div>
  )
}

function NumberInput({
  label,
  value,
  onChange,
  unit,
  min,
  max,
  step = 1,
}: {
  label: string
  value: number
  onChange: (value: number) => void
  unit?: string
  min?: number
  max?: number
  step?: number
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="input-wrap">
        <input
          type="number"
          value={Number.isFinite(value) ? value : ''}
          min={min}
          max={max}
          step={step}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        {unit && <span className="input-unit">{unit}</span>}
      </span>
    </label>
  )
}

export default function App() {
  const [tab, setTab] = useState<Tab>('model')
  const [model, setModel] = useState<LoadedModel | null>(null)
  const [importBusy, setImportBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set())
  const [isolatedId, setIsolatedId] = useState<string | null>(null)
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null)
  const [selectionMode, setSelectionMode] = useState<MeshSelectionMode>('body')
  const [picked, setPicked] = useState<PickedFeature | null>(null)
  const [meshNotice, setMeshNotice] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const [qLpm, setQLpm] = useState(0.1)
  const [flowTemp, setFlowTemp] = useState(20)
  const [flowAxis, setFlowAxis] = useState<FlowAxis>('z')
  const [gridKey, setGridKey] = useState<GridKey>('balanced')
  const [flow, setFlow] = useState<FlowResult | null>(null)
  const [flowBusy, setFlowBusy] = useState(false)
  const [flowError, setFlowError] = useState<string | null>(null)
  const [overlay, setOverlay] = useState(true)
  const [cutaway, setCutaway] = useState(false)

  const [materialId, setMaterialId] = useState('pa-cf-printed')
  const [vesselTemp, setVesselTemp] = useState(20)
  const [vesselD, setVesselD] = useState(30)
  const [vesselWall, setVesselWall] = useState(0.8)
  const [couponForce, setCouponForce] = useState(800)
  const [couponArea, setCouponArea] = useState(30)

  const [genMaterialId, setGenMaterialId] = useState('pa-cf-printed')
  const [genLoad, setGenLoad] = useState(120)
  const [genLength, setGenLength] = useState(90)
  const [genHeight, setGenHeight] = useState(50)
  const [genThickness, setGenThickness] = useState(14)
  const [genVolume, setGenVolume] = useState(0.3)
  const [genTargetSF, setGenTargetSF] = useState(2)
  const [topoGridKey, setTopoGridKey] = useState<GridKey>('balanced')
  const [topo, setTopo] = useState<TopologyResult | null>(null)
  const [topoBusy, setTopoBusy] = useState(false)
  const [topoProgress, setTopoProgress] = useState(0)
  const [topoError, setTopoError] = useState<string | null>(null)
  const [topoRunToken, setTopoRunToken] = useState(0)
  const [topoColorMode, setTopoColorMode] = useState<TopologyColorMode>('density')

  const material = MATERIAL_BY_ID[materialId]
  const genMaterial = MATERIAL_BY_ID[genMaterialId]

  const registerModel = (loaded: LoadedModel) => {
    setModel(loaded)
    setHiddenIds(new Set())
    setIsolatedId(null)
    setSelectedPartId(null)
    setPicked(null)
    setSelectionMode('body')
    setMeshNotice(null)
    setFlow(null)
    setFlowError(null)
    setTab('model')
  }

  const openFile = async (file: File) => {
    setImportBusy(true)
    setError(null)
    try {
      if (!/\.(stl|obj|ply|3mf|gltf|glb|step|stp|iges|igs)$/i.test(file.name)) throw new Error('Use STL, OBJ, PLY, 3MF, GLTF/GLB, STEP or IGES.')
      const buffer = await file.arrayBuffer()
      const loaded = await parseModelBuffer(buffer, file.name)
      registerModel(loaded)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The model could not be read.')
    } finally {
      setImportBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) void openFile(file)
  }

  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (file) void openFile(file)
  }

  const loadDemo = async () => {
    setImportBusy(true)
    setError(null)
    try {
      const loaded = await loadSampleModel('./samples/demo-nozzle.stl', 'demo-nozzle.stl')
      registerModel(loaded)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the sample.')
    } finally {
      setImportBusy(false)
    }
  }

  useEffect(() => {
    if (!model) {
      setFlow(null)
      setFlowError(null)
      setFlowBusy(false)
      return
    }
    let cancelled = false
    setFlowBusy(true)
    setFlowError(null)
    const timer = window.setTimeout(() => {
      try {
        const result = runAxisymmetricFlow(model.geometry, model.stats, {
          qLpm,
          temperatureC: flowTemp,
          axis: flowAxis,
          nr: GRIDS[gridKey].nr,
          nz: GRIDS[gridKey].nz,
        })
        if (!cancelled) {
          setFlow(result)
          setFlowError(null)
        }
      } catch (e) {
        if (!cancelled) {
          setFlow(null)
          setFlowError(e instanceof Error ? e.message : 'Flow solve failed.')
        }
      } finally {
        if (!cancelled) setFlowBusy(false)
      }
    }, 25)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [model, qLpm, flowTemp, flowAxis, gridKey])

  useEffect(() => {
    if (tab !== 'generative') return
    let cancelled = false
    setTopoBusy(true)
    setTopoProgress(0)
    setTopoError(null)
    const timer = window.setTimeout(() => {
      void runTopologyDesign(
        {
          loadN: genLoad,
          lengthMm: genLength,
          heightMm: genHeight,
          thicknessMm: genThickness,
          volumeFraction: genVolume,
          targetSF: genTargetSF,
          nelx: TOPO_GRIDS[topoGridKey].nelx,
          material: genMaterial,
        },
        (progress) => {
          if (!cancelled) setTopoProgress(progress)
        },
        64,
      )
        .then((result) => {
          if (!cancelled) {
            setTopo(result)
            setTopoProgress(1)
          }
        })
        .catch((e) => {
          if (!cancelled) {
            setTopo(null)
            setTopoError(e instanceof Error ? e.message : 'Topology optimisation failed.')
          }
        })
        .finally(() => {
          if (!cancelled) setTopoBusy(false)
        })
    }, 280)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [tab, genLoad, genLength, genHeight, genThickness, genVolume, genTargetSF, genMaterial, topoGridKey, topoRunToken])

  const generatedGeometry = useMemo(() => (topo ? buildColoredTopologyGeometry(topo, topoColorMode) : null), [topo, topoColorMode])

  const flowGeometry = useMemo(() => {
    if (!model || !flow) return null
    return buildFlowColoredGeometry(model.geometry, flow)
  }, [model, flow])

  const visibleParts = useMemo<ViewerPart[]>(() => {
    if (!model) return []
    return model.components
      .filter((component) => !hiddenIds.has(component.id) && (!isolatedId || component.id === isolatedId))
      .map((component) => ({ id: component.id, name: component.name, geometry: component.geometry }))
  }, [model, hiddenIds, isolatedId])

  const activeGeometry = tab === 'generative' ? generatedGeometry : model?.geometry ?? null
  const isGenerative = tab === 'generative'
  const hasStageGeometry = !!activeGeometry && (isGenerative || !model || visibleParts.length > 0)
  const togglePart = (id: string) => {
    setHiddenIds((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const toggleIsolate = (id: string) => {
    setIsolatedId((previous) => (previous === id ? null : id))
    setSelectedPartId(id)
    setPicked(null)
  }
  const repairMesh = () => {
    if (!model) return
    const repaired = repairModelComponents(model)
    setModel(repaired)
    setPicked(null)
    setMeshNotice(repaired.diagnostics.watertight ? 'Mesh welded and cleaned — now watertight.' : 'Mesh welded and cleaned; remaining defects listed.')
    setTab('model')
  }
  const engineBusy = tab === 'generative' ? topoBusy : flowBusy
  const engineText = tab === 'generative'
    ? topoBusy
      ? `Optimising topology · ${Math.round(topoProgress * 100)}%`
      : topo
        ? `Topology ready · ${topo.gridLabel} · ${fmt(topo.iterations, 0)} it`
        : 'Generative idle'
    : flowBusy
      ? 'Solving flow…'
      : flow
        ? `Flow solved · ${flow.iterations} CG it`
        : model
          ? 'Flow pending'
          : 'Waiting for a model'
  const page = PAGE_META[tab]
  const butane = butaneProps(flowTemp)
  const liquidVolume = liquidVolumeMl(30, flowTemp)
  const bottleMassFlow = massFlowGMin(qLpm, butane.rhoVaporAtm)
  const bottleTime = burnTimeMinForMass(30, qLpm, butane.rhoVaporAtm)
  const flameHeight = roperFlameHeightMm(qLpm, flowTemp)
  const orificeRows = orificeTable(qLpm, 30, flowTemp)
  const modelMassG = model ? meshMassGrams(model.stats.volumeMm3, material.densityGCm3) : 0
  const pv = butaneProps(vesselTemp)
  const gaugePressure = Math.max(0, pv.vaporPressurePa - 101325)
  const vessel = thinWallVessel(gaugePressure, vesselD, vesselWall)
  const vesselSF = effectiveYield(material) / Math.max(vessel.vonMisesMPa, 1e-9)
  const couponStress = couponForce / Math.max(couponArea, 1e-6)
  const couponSF = effectiveYield(material) / Math.max(couponStress, 1e-9)
  const pipeDiameter = model && flow ? 2 * Math.sqrt(flow.inletAreaMm2 / Math.PI) : 0
  const pipeLength = model?.stats.size[flowAxis === 'x' ? 'x' : flowAxis === 'y' ? 'y' : 'z'] ?? 0

  const selectMaterial = (id: string) => setMaterialId(id)

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" type="button" onClick={() => setTab('model')} aria-label="SimBase geometry">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 28 28" fill="none">
              <path d="M3.5 8.5c4.5-3.2 15.5-3.2 21 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              <path d="M3.5 14c4.5-3.2 15.5-3.2 21 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              <path d="M3.5 19.5c4.5-3.2 15.5-3.2 21 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
          </span>
          <span className="brand-name">SimBase</span>
        </button>

        <nav className="top-nav" aria-label="Workbench">
          {SECTIONS.map((section) => (
            <button
              key={section.id}
              type="button"
              className={`top-tab ${tab === section.id ? 'active' : ''}`}
              onClick={() => { setTab(section.id); if (section.id === 'flow') setCutaway(true) }}
            >
              {section.label}
            </button>
          ))}
        </nav>

        <div className="top-actions">
          <button className="btn btn-glass" onClick={() => void loadDemo()} disabled={importBusy}>
            <Play size={13} /> Load demo
          </button>
          <button className="btn btn-dark" onClick={() => inputRef.current?.click()} disabled={importBusy}>
            <Upload size={13} /> {importBusy ? 'Reading…' : 'Import model'}
          </button>
        </div>
      </header>

      <section
        className={`stage ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <div className={`stage-title ${hasStageGeometry ? '' : 'is-empty'}`}>
          <span className="kicker">{page.kicker}</span>
          <h1>{page.title}</h1>
          <p>{page.description}</p>
          <div className="engine-status">
            <span className={`status-dot ${engineBusy ? 'busy' : tab === 'generative' ? (topo ? 'ok' : '') : flow ? 'ok' : ''}`} />
            <span>{engineText}</span>
          </div>
        </div>

        {error && (
          <div className="alert" role="alert">
            <TriangleAlert size={15} /> <span>{error}</span>
          </div>
        )}

        {hasStageGeometry ? (
          <Viewer
            key={`${model?.name ?? 'generated'}-${model?.stats.triangles ?? ''}-${isGenerative ? `gen-${topoColorMode}` : tab}`}
            geometry={activeGeometry}
            parts={!isGenerative ? visibleParts : undefined}
            flowGeometry={!isGenerative ? flowGeometry : null}
            overlay={!isGenerative && tab === 'flow' && overlay && !!flowGeometry}
            cutaway={!isGenerative && cutaway}
            planeY={model?.stats.center.y ?? 0}
            dark={false}
            compact={isGenerative}
            selectionMode={!isGenerative ? selectionMode : undefined}
            selectedPartId={selectedPartId}
            selection={picked}
            onPick={!isGenerative ? (hit) => { setPicked(hit); if (hit) setSelectedPartId(hit.partId) } : undefined}
          />
        ) : model && !isGenerative ? (
          <div className="empty-state">
            <div className="empty-icon"><EyeOff size={26} strokeWidth={1.4} /></div>
            <h2>All bodies hidden</h2>
            <p>Show a component from the inspector to inspect it.</p>
            <div className="empty-actions">
              <button className="btn btn-dark" onClick={() => { setHiddenIds(new Set()); setIsolatedId(null) }}><Eye size={14} /> Show all bodies</button>
            </div>
          </div>
        ) : isGenerative ? (
          <div className="empty-state">
            <div className="empty-icon"><Sparkles size={26} strokeWidth={1.4} /></div>
            <h2>{topoError ? 'Topology failed' : topoBusy ? 'Optimising topology…' : 'No topology yet'}</h2>
            <p>{topoError ?? (topoBusy ? 'Solving finite elements and updating the narrow band' : 'Adjust the design domain and run again.')}</p>
            {topoBusy && <div className="progress-track"><span style={{ width: `${Math.max(4, topoProgress * 100)}%` }} /></div>}
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-icon"><FileBox size={28} strokeWidth={1.4} /></div>
            <h2>Drop a model to begin</h2>
            <p>STL · OBJ · PLY · 3MF · GLTF/GLB · STEP · IGES · millimetres</p>
            <div className="empty-actions">
              <button className="btn btn-dark" onClick={() => inputRef.current?.click()}><Upload size={14} /> Import model</button>
              <button className="btn btn-glass" onClick={() => void loadDemo()}><Play size={13} /> Load demo</button>
            </div>
            <span className="empty-note">Files stay in this browser.</span>
          </div>
        )}

        {hasStageGeometry && (
          <>
            <div className="stage-controls">
              {isGenerative ? (
                <span className="stage-tag"><Sparkles size={12} /> Anton narrow-band · {topo ? `${fmtInt(topo.bandCount)} band cells` : 'Q4 plane stress'}</span>
              ) : (
                <>
                  <button className={`stage-toggle ${cutaway ? 'on' : ''}`} onClick={() => setCutaway((v) => !v)}><Scissors size={12} /> Cutaway</button>
                  {tab === 'flow' && (
                    <button className={`stage-toggle ${overlay ? 'on' : ''}`} onClick={() => { setOverlay((v) => !v); setCutaway(true) }} disabled={!flowGeometry}><Waves size={12} /> Flow overlay</button>
                  )}
                  {tab === 'model' && (
                    <div className="stage-mode" role="group" aria-label="Selection mode">
                      {(['body', 'face', 'edge', 'vertex'] as MeshSelectionMode[]).map((mode) => (
                        <button key={mode} className={selectionMode === mode ? 'on' : ''} onClick={() => { setSelectionMode(mode); setPicked(null) }}>{mode === 'body' ? 'Object' : mode[0].toUpperCase() + mode.slice(1)}</button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="stage-corner">
              {isGenerative ? (
                <span>{topo ? `${topo.gridLabel} elements · ${fmt(topo.volumeFractionActual * 100, 1)}% material · t ${fmt(topo.thicknessMm, 1)} mm` : 'SIMP · Q4 plane stress'}</span>
              ) : (
                <span>{model ? `${model.components.length} ${model.components.length === 1 ? 'body' : 'bodies'} · ${fmtInt(model.stats.triangles)} tris · ${model.diagnostics.watertight ? 'watertight' : 'mesh defects'}` : `${flowAxis.toUpperCase()} axis · ready`}</span>
              )}
            </div>
            {tab === 'flow' && flow && (
              <div className="stage-legend">
                <span>Flow speed</span>
                <div className="legend-ramp flow-ramp-main" />
                <span>{flow.peakSpeedMmS.toFixed(0)} mm/s</span>
              </div>
            )}
            {isGenerative && topo && (
              <div className="stage-legend">
                <span>{topoColorMode === 'mono' ? 'Monochrome' : topoColorMode === 'density' ? 'Density' : 'Stress'}</span>
                {topoColorMode !== 'mono' && <div className="legend-ramp" />}
                <span>{topoColorMode === 'mono' ? topo.material.short : topoColorMode === 'density' ? '0.4 → 1.0' : `0 → ${fmt(topo.maxStressMPa, 1)} MPa`}</span>
              </div>
            )}
            {isGenerative && topoBusy && topo && (
              <div className="stage-progress"><span className="spinner" /> Re-optimising topology · {Math.round(topoProgress * 100)}%</div>
            )}
            {dragging && <div className="drop-shade">Release to import a model</div>}
          </>
        )}
      </section>

      <aside className="inspector" aria-label="Study controls">
              {tab === 'model' && (
                <>
                  <div className="project-strip">
                    <button className="project-id" onClick={() => inputRef.current?.click()}>
                      <span className="project-icon"><FileBox size={16} strokeWidth={1.6} /></span>
                      <span className="project-copy">
                        <span className="project-name">{model ? model.name : 'No model loaded'}</span>
                        <span className="project-meta">{model ? `${model.format.toUpperCase()} · ${fmtInt(model.stats.triangles)} tris · ${model.components.length} ${model.components.length === 1 ? 'body' : 'bodies'}` : '10 formats · local only'}</span>
                      </span>
                      <Upload size={13} className="project-upload" />
                    </button>
                    <span className="privacy-pill"><span className="live-dot" /> local</span>
                  </div>

                  {model && (
                    <div className="component-browser">
                      <div className="component-head">
                        <span className="eyebrow">Components</span>
                        {isolatedId && <button className="link-btn" onClick={() => setIsolatedId(null)}>Show all</button>}
                      </div>
                      <div className="component-list">
                        {model.components.map((component) => {
                          const hidden = hiddenIds.has(component.id) || (!!isolatedId && isolatedId !== component.id)
                          const active = selectedPartId === component.id
                          return (
                            <div key={component.id} className={`component-row ${active ? 'on' : ''} ${hidden ? 'dim' : ''}`}>
                              <button className="component-main" onClick={() => { setSelectedPartId(component.id); setSelectionMode('body'); setPicked(null) }}>
                                <span className="component-swatch" style={{ background: active ? 'var(--accent)' : '#9aa9ae' }} />
                                <span className="component-copy">
                                  <span className="component-name">{component.name}</span>
                                  <span className="component-meta">{fmtInt(component.stats.triangles)} tris · {component.diagnostics.watertight ? 'closed' : summarizeDiagnostics(component.diagnostics)}</span>
                                </span>
                              </button>
                              <button className="icon-btn" aria-label={hidden ? 'Show component' : 'Hide component'} title={hidden ? 'Show component' : 'Hide component'} onClick={() => togglePart(component.id)}>
                                {hidden ? <EyeOff size={13} /> : <Eye size={13} />}
                              </button>
                              <button className={`icon-btn ${isolatedId === component.id ? 'active' : ''}`} aria-label="Isolate component" title="Isolate component" onClick={() => toggleIsolate(component.id)}>
                                <Focus size={13} />
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                  <div className="inspector-head">
                    <span className="eyebrow">Mesh report</span>
                    <span className="mono-tag">{model ? `${model.format.toUpperCase()} · ${model.components.length} ${model.components.length === 1 ? 'body' : 'bodies'}` : '—'}</span>
                  </div>
                  {model ? (
                    <>
                      <div className="metric-grid">
                        <Metric label="Volume" value={fmt(model.stats.volumeMm3, 0)} hint="mm³ · closed-mesh estimate" />
                        <Metric label="Surface area" value={fmt(model.stats.areaMm2, 0)} hint="mm²" />
                        <Metric label="Triangles" value={fmtInt(model.stats.triangles)} hint={`${fmtInt(model.stats.vertices)} vertices`} />
                        <Metric label="Envelope" value={`${fmt(model.stats.size.x, 1)} × ${fmt(model.stats.size.y, 1)} × ${fmt(model.stats.size.z, 1)}`} hint="mm · X × Y × Z" />
                      </div>

                      <div className="section-block">
                        <div className="block-head"><span>Mesh health</span><span className="block-hint">{model.diagnostics.watertight ? 'closed' : 'needs attention'}</span></div>
                        <div className={`inline-note ${model.diagnostics.watertight ? 'good' : 'warn'}`}>
                          {model.diagnostics.watertight ? <Check size={13} /> : <TriangleAlert size={13} />}
                          {model.diagnostics.watertight ? 'Watertight on the welded mesh — 0 boundary / non-manifold edges.' : summarizeDiagnostics(model.diagnostics)}
                        </div>
                        <div className="property-rows compact">
                          <div><span>Boundary edges</span><b>{fmtInt(model.diagnostics.boundaryEdges)}</b></div>
                          <div><span>Non-manifold edges</span><b>{fmtInt(model.diagnostics.nonManifoldEdges)}</b></div>
                          <div><span>Degenerate triangles</span><b>{fmtInt(model.diagnostics.degenerateTriangles)}</b></div>
                          <div><span>Connected shells</span><b>{fmtInt(model.diagnostics.shells)}</b></div>
                          <div><span>Units</span><b>millimetres · assumed</b></div>
                        </div>
                        {!model.diagnostics.watertight && (
                          <button className="btn btn-wide" onClick={repairMesh}><Sparkles size={14} /> Weld & clean mesh</button>
                        )}
                        {meshNotice && <div className="inline-note">{meshNotice}</div>}
                      </div>

                      {picked && (
                        <div className="section-block">
                          <div className="block-head"><span>Mesh selection</span><span className="block-hint">{picked.type}</span></div>
                          <div className="property-rows compact">
                            <div><span>Body</span><b>{model.components.find((c) => c.id === picked.partId)?.name ?? picked.partName}</b></div>
                            <div><span>{picked.type === 'vertex' ? 'Vertex triangle' : picked.type === 'edge' ? 'Edge triangle' : picked.type === 'face' ? 'Face triangle' : 'Triangle'}</span><b>{picked.elementId ? `T${fmtInt(picked.elementId)}` : '—'}</b></div>
                            <div><span>Position (local)</span><b>{picked.coordinates.map((v) => fmt(v, 2)).join(', ')} mm</b></div>
                            {picked.areaMm2 !== undefined && <div><span>Triangle area</span><b>{fmt(picked.areaMm2, 3)} mm²</b></div>}
                            {picked.type === 'edge' && picked.vertices && picked.vertices.length === 2 && (
                              <div><span>Edge length</span><b>{fmt(Math.hypot(picked.vertices[0][0] - picked.vertices[1][0], picked.vertices[0][1] - picked.vertices[1][1], picked.vertices[0][2] - picked.vertices[1][2]), 2)} mm</b></div>
                            )}
                          </div>
                          <div className="inspector-foot-note">Selection is on the tessellated simulation mesh (element IDs). NURBS/B-rep face IDs require a CAD kernel and are not preserved by STL/OBJ.</div>
                        </div>
                      )}

                      <div className="section-block">
                        <div className="block-head"><span>Material mass</span><span className="block-hint">from mesh volume</span></div>
                        <div className="mass-list">
                          {MATERIALS.slice(0, 3).map((m) => (
                            <div className="mass-row" key={m.id}>
                              <span className="mass-name"><i style={{ background: m.swatch }} />{m.short}</span>
                              <span className="mass-val">{fmt(meshMassGrams(model.stats.volumeMm3, m.densityGCm3), 1)} g</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="section-block">
                        <div className="block-head"><span>Axisymmetric slice</span><span className="block-hint">for flow</span></div>
                        {flowError ? (
                          <div className="inline-note warn"><TriangleAlert size={13} /> {flowError}</div>
                        ) : flowBusy ? (
                          <div className="inline-note"><span className="spinner" /> Extracting bore and solving pressure…</div>
                        ) : flow ? (
                          <>
                            <div className="inline-note good"><Check size={13} /> Through-channel detected · {fmt(flow.inletAreaMm2, 1)} mm² inlet / {fmt(flow.outletAreaMm2, 1)} mm² outlet</div>
                            <button className="btn btn-wide" onClick={() => { setTab('flow'); setCutaway(true) }}><Waves size={14} /> Open laminar flow bench <ChevronRight size={14} /></button>
                          </>
                        ) : (
                          <div className="inline-note">Import a model to test flow.</div>
                        )}
                      </div>
                      <div className="inspector-foot-note">Volume is computed from the triangle mesh; it assumes a closed STL/OBJ. Use the flow bench for the internal bore and strength for pressure containment.</div>
                    </>
                  ) : (
                    <div className="side-empty">
                      <div className="side-empty-icon"><Layers size={20} strokeWidth={1.5} /></div>
                      <h3>No geometry yet</h3>
                      <p>Import STL, OBJ, PLY, 3MF, GLTF/GLB, STEP or IGES. For flow, use a single-solid body with a through-bore. SimBase assumes millimetres and Z as the flow axis.</p>
                      <button className="btn btn-wide" onClick={() => inputRef.current?.click()}><Upload size={14} /> Import model</button>
                    </div>
                  )}
                </>
              )}

              {tab === 'flow' && (
                <>
                  <div className="inspector-head">
                    <span className="eyebrow">Flow bench</span>
                    <span className="mono-tag">Darcy + HP</span>
                  </div>
                  <div className="control-grid two">
                    <NumberInput label="Butane flow" value={qLpm} onChange={setQLpm} unit="L/min" min={0.005} max={2} step={0.01} />
                    <NumberInput label="Temperature" value={flowTemp} onChange={setFlowTemp} unit="°C" min={0} max={60} step={1} />
                  </div>
                  <div className="segmented-row">
                    <span className="field-label">Grid</span>
                    <div className="segmented">
                      {(Object.keys(GRIDS) as GridKey[]).map((key) => (
                        <button key={key} className={gridKey === key ? 'on' : ''} onClick={() => setGridKey(key)}>{GRIDS[key].label}</button>
                      ))}
                    </div>
                  </div>
                  <div className="segmented-row">
                    <span className="field-label">Flow axis</span>
                    <div className="segmented three">
                      {(['x', 'y', 'z'] as FlowAxis[]).map((a) => (
                        <button key={a} className={flowAxis === a ? 'on' : ''} onClick={() => setFlowAxis(a)}>{a.toUpperCase()}</button>
                      ))}
                    </div>
                  </div>

                  {model && model.components.length > 1 && (
                    <div className="inline-note warn"><TriangleAlert size={13} /> Multi-body model: the flow bench slices the combined mesh. Use a single-body through-bore for reliable results.</div>
                  )}
                  {flowError && !flow && (
                    <div className="inline-note warn"><TriangleAlert size={13} /> {flowError}</div>
                  )}
                  {flow && (
                    <>
                      <div className="metric-grid flow-metrics">
                        <Metric label="Pressure drop" value={`${fmt(flow.dpPa, 3)} Pa`} hint="at the set flow" />
                        <Metric label="Peak speed" value={`${fmt(flow.peakSpeedMmS, 0)} mm/s`} hint="pore-free channel max" />
                        <Metric label="Min area Re" value={fmt(flow.minAreaRe, 0)} hint={`Dh ${fmt(flow.minAreaDhMm, 2)} mm`} tone={flow.minAreaRe > 2300 ? 'bad' : 'good'} />
                        <Metric label="Min flow area" value={`${fmt(flow.minAreaMm2, 2)} mm²`} hint={`${flow.iterations} CG it${flowBusy ? ' · updating' : ''}`} />
                      </div>
                      <div className="section-block tight">
                        <div className="block-head"><span>Velocity field</span><span className="block-hint">radial scale expanded</span></div>
                        <FlowField flow={flow} height={190} />
                      </div>
                      <div className="section-block">
                        <div className="block-head"><span>Butane vapour · {flowTemp} °C</span><span className="block-hint">{butane.vaporPressureBar.toFixed(2)} bar abs</span></div>
                        <div className="property-rows">
                          <div><span>Density (1 atm)</span><b>{butane.rhoVaporAtm.toFixed(2)} kg/m³</b></div>
                          <div><span>Vapour pressure</span><b>{butane.vaporPressureBar.toFixed(2)} bar abs</b></div>
                          <div><span>Dynamic viscosity</span><b>{butane.muVapor.toExponential(2)} Pa·s</b></div>
                          <div><span>Kinematic viscosity</span><b>{butane.nuVaporAtm.toExponential(2)} m²/s</b></div>
                          <div><span>Specific heat</span><b>{(butane.cpVapor / 1000).toFixed(2)} kJ/kg·K</b></div>
                          <div><span>Latent heat</span><b>{fmt(butane.latentKJkg, 0)} kJ/kg</b></div>
                        </div>
                      </div>
                      <div className="section-block">
                        <div className="block-head"><span>Pipe check · inlet equivalent</span><span className="block-hint">HP</span></div>
                        <div className="property-rows">
                          <div><span>Bore / length</span><b>Ø {fmt(pipeDiameter, 2)} × {fmt(pipeLength, 1)} mm</b></div>
                          <div><span>Velocity</span><b>{fmt(velocityPipeMmS(qLpm, pipeDiameter), 0)} mm/s</b></div>
                          <div><span>Re (inlet)</span><b>{fmt(reynoldsPipe(qLpm, pipeDiameter, butane.rhoVaporAtm, butane.muVapor), 0)}</b></div>
                          <div><span>Hagen–Poiseuille ΔP</span><b>{fmt(poiseuillePressurePa(qLpm, pipeDiameter, pipeLength, butane.muVapor), 3)} Pa</b></div>
                        </div>
                      </div>
                      <div className="section-block">
                        <div className="block-head"><span>Orifice / flame screen</span><span className="block-hint">30 g · {flowTemp} °C</span></div>
                        <div className="mini-callout">
                          <span>Roper flame <b>{fmt(flameHeight, 0)} mm</b></span>
                          <span>Burn time <b>{fmt(bottleTime, 1)} min</b></span>
                          <span>Mass flow <b>{fmt(bottleMassFlow, 3)} g/min</b></span>
                        </div>
                        <div className="table-wrap">
                          <table className="mini-table">
                            <thead><tr><th>Ø</th><th>Re</th><th>Flame</th><th>Regime</th></tr></thead>
                            <tbody>
                              {orificeRows.map((r) => (
                                <tr key={r.diameterMm}>
                                  <td>{r.diameterMm} mm</td>
                                  <td>{fmt(r.reynolds, 0)}</td>
                                  <td>{fmt(r.flameHeightMm, 0)} mm</td>
                                  <td className={r.laminar ? 'ok-text' : 'bad-text'}>{r.laminar ? 'laminar' : 'transition'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                      <div className="inspector-foot-note">Reduced-order axisymmetric model: local permeability follows Hagen–Poiseuille, but radial flow, inertia, turbulence and heat transfer are not resolved. Use the bench to compare geometry, then test.</div>
                    </>
                  )}
                  {!model && !flowError && (
                    <div className="side-empty"><h3>No model loaded</h3><p>Import an axisymmetric body or load the demo nozzle to run the flow bench.</p><button className="btn btn-wide" onClick={() => void loadDemo()}><Play size={13} /> Load demo nozzle</button></div>
                  )}
                </>
              )}

              {tab === 'strength' && (
                <>
                  <div className="inspector-head">
                    <span className="eyebrow">Material variant</span>
                    <span className="mono-tag">{material.family === 'polymer' ? 'printed' : 'metal'}</span>
                  </div>
                  <div className="material-tabs">
                    {MATERIALS.map((m) => (
                      <button key={m.id} className={materialId === m.id ? 'on' : ''} onClick={() => selectMaterial(m.id)}>
                        <i style={{ background: m.swatch }} />
                        <span>{m.short}</span>
                      </button>
                    ))}
                  </div>
                  <div className="property-rows compact">
                    <div><span>{material.name}</span><b>{material.process}</b></div>
                    <div><span>Effective yield</span><b>{fmt(effectiveYield(material), 1)} MPa</b></div>
                    <div><span>Effective ultimate</span><b>{fmt(effectiveUltimate(material), 1)} MPa</b></div>
                    <div><span>Modulus · density</span><b>{material.E_GPa} GPa · {material.densityGCm3} g/cm³</b></div>
                    <div><span>Static / charge</span><b>{material.electrostatic}</b></div>
                  </div>
                  <div className="inspector-foot-note">{material.note}</div>

                  <div className="section-block">
                    <div className="block-head"><span>Pressure vessel screen</span><span className="block-hint">thin-wall · butane Psat</span></div>
                    <div className="control-grid three">
                      <NumberInput label="Temp" value={vesselTemp} onChange={setVesselTemp} unit="°C" min={0} max={60} />
                      <NumberInput label="Outer Ø" value={vesselD} onChange={setVesselD} unit="mm" min={5} max={120} />
                      <NumberInput label="Wall" value={vesselWall} onChange={setVesselWall} unit="mm" min={0.2} max={12} step={0.1} />
                    </div>
                    <div className="metric-grid compact">
                      <Metric label="Hoop stress" value={`${fmt(vessel.hoopMPa, 2)} MPa`} hint="pD / 2t" />
                      <Metric label="Axial stress" value={`${fmt(vessel.axialMPa, 2)} MPa`} hint="pD / 4t" />
                      <Metric label="von Mises" value={`${fmt(vessel.vonMisesMPa, 2)} MPa`} hint={`Δp ${fmt(gaugePressure / 1e5, 2)} bar`} />
                      <Metric label="Yield SF" value={fmt(vesselSF, 1)} hint="effective yield" tone={vesselSF >= 2 ? 'good' : vesselSF >= 1 ? undefined : 'bad'} />
                    </div>
                    <div className={`inline-note ${vesselSF >= 2 ? 'good' : 'warn'}`}>
                      {vesselSF >= 2 ? <Check size={13} /> : <TriangleAlert size={13} />}
                      {vesselSF >= 2 ? '≥ 2× effective-yield margin at this wall.' : vesselSF >= 1 ? 'Below a 2× target — thicken, reduce diameter or change material.' : 'Below effective yield — not a safe geometry.'}
                    </div>
                  </div>

                  <div className="section-block">
                    <div className="block-head"><span>Tensile coupon</span><span className="block-hint">measured force / area</span></div>
                    <div className="control-grid two">
                      <NumberInput label="Failure force" value={couponForce} onChange={setCouponForce} unit="N" min={0} step={10} />
                      <NumberInput label="Cross-section" value={couponArea} onChange={setCouponArea} unit="mm²" min={0.1} step={1} />
                    </div>
                    <div className="property-rows">
                      <div><span>Apparent tensile strength</span><b>{fmt(couponStress, 1)} MPa</b></div>
                      <div><span>SF vs effective yield</span><b className={couponSF >= 1 ? 'ok-text' : 'bad-text'}>{fmt(couponSF, 2)}</b></div>
                      <div><span>SF vs effective ultimate</span><b>{fmt(effectiveUltimate(material) / Math.max(couponStress, 1e-9), 2)}</b></div>
                    </div>
                  </div>

                  <div className="section-block">
                    <div className="block-head"><span>Imported model mass</span><span className="block-hint">{material.short}</span></div>
                    {model ? (
                      <div className="property-rows">
                        <div><span>Mesh volume</span><b>{fmt(model.stats.volumeMm3, 0)} mm³</b></div>
                        <div><span>Mass in {material.short}</span><b>{fmt(modelMassG, 1)} g</b></div>
                        <div><span>Envelope</span><b>{fmt(model.stats.size.x, 1)} × {fmt(model.stats.size.y, 1)} × {fmt(model.stats.size.z, 1)} mm</b></div>
                      </div>
                    ) : (
                      <div className="inline-note">Import a mesh to estimate mass in this material.</div>
                    )}
                  </div>
                  <div className="inspector-foot-note">Thin-wall hoop model assumes a closed cylindrical pressure boundary and gauge pressure Psat − 1 atm. Coupon values are user inputs; printed-material strength depends on orientation and process. Static notes are qualitative.</div>
                </>
              )}

              {tab === 'generative' && (
                <>
                  <div className="inspector-head">
                    <span className="eyebrow">Topology synthesis</span>
                    <span className="mono-tag">SIMP · OC</span>
                  </div>
                  <div className="material-tabs gen-tabs">
                    {MATERIALS.map((m) => (
                      <button key={m.id} className={genMaterialId === m.id ? 'on' : ''} onClick={() => setGenMaterialId(m.id)}>
                        <i style={{ background: m.swatch }} />
                        <span>{m.short}</span>
                      </button>
                    ))}
                  </div>

                  <div className="control-grid two">
                    <NumberInput label="Tip load" value={genLoad} onChange={setGenLoad} unit="N" min={1} max={3000} step={5} />
                    <NumberInput label="SF target · check" value={genTargetSF} onChange={setGenTargetSF} unit="×" min={1} max={10} step={0.1} />
                    <NumberInput label="Span" value={genLength} onChange={setGenLength} unit="mm" min={30} max={300} step={5} />
                    <NumberInput label="Height" value={genHeight} onChange={setGenHeight} unit="mm" min={15} max={200} step={5} />
                    <NumberInput label="Depth" value={genThickness} onChange={setGenThickness} unit="mm" min={4} max={60} step={1} />
                    <NumberInput label="Material budget" value={Math.round(genVolume * 100)} onChange={(v) => setGenVolume(Math.min(0.65, Math.max(0.1, v / 100)))} unit="%" min={10} max={65} step={1} />
                  </div>
                  <div className="segmented-row">
                    <span className="field-label">Mesh resolution</span>
                    <div className="segmented">
                      {(Object.keys(TOPO_GRIDS) as GridKey[]).map((key) => (
                        <button key={key} className={topoGridKey === key ? 'on' : ''} onClick={() => setTopoGridKey(key)}>{TOPO_GRIDS[key].label}</button>
                      ))}
                    </div>
                  </div>
                  <div className="inline-note">
                    <Info size={13} /> Anton narrow-band SIMP: initial full-domain iterations, then only interface-band cells update. Left edge fixed, right edge loaded at mid-height, {Math.round(genVolume * 100)}% material, density filter r = 1.5, penalty 3.
                  </div>
                  <div className="segmented-row color-row">
                    <span className="field-label">Surface colour</span>
                    <div className="segmented three" role="group" aria-label="Topology colour map">
                      {(['density', 'stress', 'mono'] as TopologyColorMode[]).map((mode) => (
                        <button key={mode} className={topoColorMode === mode ? 'on' : ''} onClick={() => setTopoColorMode(mode)}>
                          {mode === 'mono' ? 'Mono' : mode[0].toUpperCase() + mode.slice(1)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {topoError && <div className="inline-note warn"><TriangleAlert size={13} /> {topoError}</div>}
                  {topoBusy && (
                    <div className="section-block tight">
                      <div className="block-head"><span>Optimising density field</span><span className="block-hint">{Math.round(topoProgress * 100)}%</span></div>
                      <div className="progress-track"><span style={{ width: `${Math.max(4, topoProgress * 100)}%` }} /></div>
                    </div>
                  )}

                  {topo && (
                    <>
                      <div className="metric-grid compact">
                        <Metric label="Mass" value={`${fmt(topo.massG, 1)} g`} hint={`${fmt(topo.volumeFractionActual * 100, 1)}% of domain · ${topo.material.short}`} />
                        <Metric label="Safety factor" value={fmt(topo.safetyFactor, 2)} hint={`target ${genTargetSF}×`} tone={topo.feasible ? 'good' : 'bad'} />
                        <Metric label="Tip deflection" value={`${fmt(topo.deflectionMm, 3)} mm`} hint={`${fmt(topo.stiffnessNmm, 0)} N/mm`} />
                        <Metric label="Peak stress" value={`${fmt(topo.maxStressMPa, 2)} MPa`} hint={`p99 ${fmt(topo.p99StressMPa, 2)} MPa`} />
                      </div>
                      <div className={`inline-note ${topo.feasible ? 'good' : 'warn'}`}>
                        {topo.feasible ? <Check size={13} /> : <TriangleAlert size={13} />}
                        {topo.feasible ? `Meets the ${genTargetSF}× effective-yield target at element-centroid stress.` : `Below ${genTargetSF}× target — increase material budget, reduce load or change material.`}
                      </div>
                      <div className="property-rows compact">
                        <div><span>Optimal topology</span><b>{topo.gridLabel} Q4 elements</b></div>
                        <div><span>Anton narrow band</span><b>{topo.narrowBand ? `${fmtInt(topo.bandCount)} moving cells` : 'full domain'}</b></div>
                        <div><span>Active elements</span><b>{fmtInt(topo.activeCount)} of {fmtInt(topo.nelx * topo.nely)}</b></div>
                        <div><span>Extruded volume</span><b>{fmt((topo.activeCount * (topo.lengthMm / topo.nelx) * (topo.heightMm / topo.nely) * topo.thicknessMm), 0)} mm³</b></div>
                        <div><span>Convergence</span><b>{topo.iterations} it · Δρ {topo.convergence.toFixed(3)}</b></div>
                        <div><span>Material</span><b>{topo.material.name}</b></div>
                      </div>
                    </>
                  )}

                  <div className="section-actions">
                    <button className="btn btn-dark btn-wide" onClick={() => topo && downloadTopologyStl(topo)} disabled={!topo || topoBusy}>
                      <Download size={14} /> Export topology STL
                    </button>
                    <button className="btn btn-wide" onClick={() => setTopoRunToken((v) => v + 1)} disabled={topoBusy}>
                      <Sparkles size={14} /> Run topology again
                    </button>
                  </div>
                  <div className="inspector-foot-note">Anton-style narrow-band SIMP adapted from github.com/senthurayyappan/anton to a browser 2D Q4 plane-stress solver (not the Blender/Taichi add-on). Density and element-centroid von Mises stress drive the surface colours; output is a voxel-boundary solid. Validate with full FEA and physical tests.</div>
                </>
              )}
      </aside>

      <input ref={inputRef} className="file-input" type="file" accept=".stl,.obj,.ply,.3mf,.gltf,.glb,.step,.stp,.iges,.igs" onChange={onFileChange} />
    </div>
  )
}
