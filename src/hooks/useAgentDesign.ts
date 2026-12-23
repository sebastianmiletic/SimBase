import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AGENT_PRESETS,
  agentError,
  agentFileUrl,
  agentService,
  agentSurfaceColors,
  colorGeometryByFaceValues,
  fetchAgentSurfaceStl,
  getAgentStatus,
  type AgentBaseResponse,
  type AgentColorMode,
  type AgentFinal,
  type AgentJobStatus,
  type AgentOptimization,
  type AgentPresetId,
  type AgentPrint,
  type AgentProgress,
  type AgentResolution,
  type AgentStatus,
  type AgentSummary,
  type AgentSurface,
  type AgentSurfaceColors,
  type AgentValidation,
} from '../lib/agent'
import { parseModelBuffer, type LoadedModel } from '../lib/mesh'

export type AgentStage = 'idle' | 'starting' | 'optimizing' | 'surface' | 'validating' | 'print' | 'exporting' | 'ready' | 'done' | 'error'

export interface AgentData {
  runId: string | null
  attempt: number | null
  title: string | null
  optimization: AgentOptimization | null
  surface: AgentSurface | null
  validation: AgentValidation | null
  print: AgentPrint | null
  summary: AgentSummary | null
  final: AgentFinal | null
}

const EMPTY_DATA: AgentData = {
  runId: null,
  attempt: null,
  title: null,
  optimization: null,
  surface: null,
  validation: null,
  print: null,
  summary: null,
  final: null,
}

const BUSY_STAGES: AgentStage[] = ['starting', 'optimizing', 'surface', 'validating', 'print', 'exporting']

function sleep(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms))
}

function abortError() {
  const error = new Error('Stopped')
  error.name = 'AbortError'
  return error
}

export function useAgentDesign() {
  const [status, setStatus] = useState<AgentStatus | null | undefined>(undefined)
  const [preset, setPreset] = useState<AgentPresetId>('cantilever')
  const [resolution, setResolution] = useState<AgentResolution>('coarse')
  const [volumePct, setVolumePct] = useState(30)
  const [stage, setStage] = useState<AgentStage>('idle')
  const [progress, setProgress] = useState<AgentProgress>({})
  const [data, setData] = useState<AgentData>(EMPTY_DATA)
  const [agentModel, setAgentModel] = useState<LoadedModel | null>(null)
  const [colorField, setColorField] = useState<AgentSurfaceColors | null>(null)
  const [colorMode, setColorMode] = useState<AgentColorMode>('stress')
  const [message, setMessage] = useState<string | null>(null)
  const tokenRef = useRef(0)
  const jobRef = useRef<{ runId: string; jobId: string } | null>(null)

  const refreshStatus = async () => {
    setStatus(undefined)
    const found = await getAgentStatus()
    setStatus(found)
    return found
  }

  useEffect(() => {
    let alive = true
    void getAgentStatus().then((found) => {
      if (alive) setStatus(found)
    })
    return () => {
      alive = false
    }
  }, [])

  const busy = BUSY_STAGES.includes(stage)
  const presetMeta = AGENT_PRESETS.find((item) => item.id === preset) ?? AGENT_PRESETS[0]

  const choosePreset = (id: AgentPresetId) => {
    if (busy) return
    setPreset(id)
    const meta = AGENT_PRESETS.find((item) => item.id === id)
    if (meta) setVolumePct(Math.round(meta.volumeFraction * 100))
    setMessage(null)
  }

  const mergeData = (partial: Partial<AgentData>) => {
    setData((previous) => ({ ...previous, ...partial }))
  }

  const waitJob = async (runId: string, jobId: string, token: number): Promise<AgentJobStatus> => {
    for (;;) {
      if (tokenRef.current !== token) throw abortError()
      const state = await agentService<AgentJobStatus>('job_status', { run_id: runId, job_id: jobId })
      if (!state.ok) throw agentError(state, 'Topology Agent job status failed.')
      if (state.state === 'done') return state
      if (state.state === 'failed' || state.state === 'cancelled' || state.state === 'stale') {
        const detail = state.error || state.message || state.hint
        throw new Error(typeof detail === 'string' && detail ? detail : `Topology Agent job ${state.state}.`)
      }
      setProgress({
        iteration: state.iteration,
        beta: state.beta,
        compliance: state.compliance,
        graynessPct: state.grayness_pct,
        elapsedS: state.elapsed_s,
        etaS: state.eta_s,
        maxIter: state.max_iter,
        message: state.message,
      })
      await sleep(1100)
    }
  }

  const run = async () => {
    if (busy) return
    if (!status) {
      const found = await refreshStatus()
      if (!found) {
        setMessage('Topology Agent backend is offline. Run `npm run setup:agent` and start with `simbase`.')
        return
      }
    }
    const token = ++tokenRef.current
    jobRef.current = null
    setMessage(null)
    setProgress({})
    setStage('starting')
    setData({ ...EMPTY_DATA, title: presetMeta.label })
    setAgentModel(null)
    setColorField(null)

    try {
      const example = await agentService<AgentBaseResponse & { spec?: Record<string, unknown> }>('get_example', { name: preset })
      if (!example.ok || !example.spec) throw agentError(example, 'Could not load the Topology Agent preset.')
      const spec = JSON.parse(JSON.stringify(example.spec)) as Record<string, any>
      const vf = Math.max(0.05, Math.min(0.6, volumePct / 100))
      spec.constraints = { ...(spec.constraints ?? {}), volume_fraction: vf }
      spec.name = `${String(spec.name ?? preset)}-simbase`
      spec.description = `${String(spec.description ?? '')} (Run from SimBase; material budget ${Math.round(vf * 100)}%.)`
      const title = `${presetMeta.label} · ${Math.round(vf * 100)}% material`
      const created = await agentService<AgentBaseResponse & { run_id?: string }>('create_run', {
        spec,
        title,
        request_text: 'Run a real 3D topology-optimised part from the SimBase workbench. User clicked Run 3D design.',
      })
      if (!created.ok || !created.run_id) throw agentError(created, 'Could not create a Topology Agent run.')
      const runId = created.run_id
      mergeData({ runId, title })
      if (tokenRef.current !== token) throw abortError()

      const domain = await agentService<AgentBaseResponse>('build_domain', { run_id: runId, resolution })
      if (!domain.ok) throw agentError(domain, 'Topology Agent could not build the 3D design domain.')
      if (tokenRef.current !== token) throw abortError()

      const approved = await agentService<AgentBaseResponse>('approve_spec', {
        run_id: runId,
        user_confirmation: `User clicked Run 3D design in SimBase for ${title}; setup approved for ${resolution} optimisation.`,
      })
      if (!approved.ok) throw agentError(approved, 'Topology Agent did not accept setup approval.')
      if (tokenRef.current !== token) throw abortError()

      setStage('optimizing')
      const started = await agentService<AgentBaseResponse & { job_id?: string; attempt?: number }>('start_optimization', {
        run_id: runId,
        resolution,
        reason: `SimBase browser ${resolution} run at ${Math.round(vf * 100)}% material`,
        volume_fraction: vf,
      })
      if (!started.ok || !started.job_id) throw agentError(started, 'Topology Agent did not start optimisation.')
      const attempt = started.attempt ?? null
      mergeData({ attempt })
      jobRef.current = { runId, jobId: started.job_id }
      const optStatus = await waitJob(runId, started.job_id, token)
      mergeData({ optimization: (optStatus.result as AgentOptimization) ?? null })
      if (tokenRef.current !== token) throw abortError()

      setStage('surface')
      setProgress({})
      const surf = await agentService<AgentBaseResponse & { surface?: AgentSurface }>('extract_surface', { run_id: runId, attempt })
      if (!surf.ok) throw agentError(surf, 'Topology Agent could not extract the smooth STL surface.')
      mergeData({ surface: surf.surface ?? null })
      if (tokenRef.current !== token) throw abortError()

      setStage('validating')
      const valJob = await agentService<AgentBaseResponse & { job_id?: string }>('start_validation', { run_id: runId, attempt })
      if (!valJob.ok || !valJob.job_id) throw agentError(valJob, 'Topology Agent did not start re-analysis.')
      jobRef.current = { runId, jobId: valJob.job_id }
      const valStatus = await waitJob(runId, valJob.job_id, token)
      const validation = (valStatus.result as AgentValidation) ?? {}
      mergeData({ validation })
      if (tokenRef.current !== token) throw abortError()

      try {
        const [stl, colors] = await Promise.all([
          fetchAgentSurfaceStl(runId, attempt ?? 1, `${preset}_3d.stl`),
          agentSurfaceColors(runId, attempt ?? 1),
        ])
        const loaded = await parseModelBuffer(stl.buffer, stl.name)
        if (tokenRef.current === token) {
          setAgentModel(loaded)
          setColorField(colors)
        }
      } catch (colourError) {
        try {
          const stl = await fetchAgentSurfaceStl(runId, attempt ?? 1, `${preset}_3d.stl`)
          const loaded = await parseModelBuffer(stl.buffer, stl.name)
          if (tokenRef.current === token) setAgentModel(loaded)
        } catch {
          // The numeric result is still valid even if the browser preview cannot be loaded.
        }
        if (tokenRef.current === token) {
          setMessage(`3D stress colours unavailable: ${colourError instanceof Error ? colourError.message : 'unknown error'}`)
        }
      }
      if (tokenRef.current !== token) throw abortError()

      setStage('print')
      const print = await agentService<AgentBaseResponse & { print?: AgentPrint }>('check_print', { run_id: runId, attempt })
      if (!print.ok) throw agentError(print, 'Topology Agent printability check failed.')
      mergeData({ print: print.print ?? null })

      const summary = await agentService<AgentSummary>('get_run_summary', { run_id: runId })
      if (summary.ok) mergeData({ summary })
      if (tokenRef.current !== token) throw abortError()
      setStage('ready')
      setProgress({})
    } catch (error) {
      if (tokenRef.current !== token) return
      if (error instanceof Error && error.name === 'AbortError') {
        setStage('idle')
        setProgress({})
        return
      }
      setMessage(error instanceof Error ? error.message : 'Topology Agent failed.')
      setStage('error')
      setProgress({})
    } finally {
      if (tokenRef.current === token) jobRef.current = null
    }
  }

  const stop = async () => {
    tokenRef.current += 1
    const job = jobRef.current
    jobRef.current = null
    if (job) {
      try {
        await agentService('cancel_job', { run_id: job.runId, job_id: job.jobId })
      } catch {
        // best effort; the token already detaches this browser from the result
      }
    }
    setStage('idle')
    setProgress({})
    setMessage('Run stopped by user.')
  }

  const exportDesign = async () => {
    if (!data.runId || data.attempt == null || !data.print?.recommended_orientation || busy) return
    const token = tokenRef.current
    setStage('exporting')
    setMessage(null)
    try {
      const validated = !!data.validation?.passed
      const result = await agentService<AgentFinal>('finalize', {
        run_id: data.runId,
        attempt: data.attempt,
        orientation: data.print.recommended_orientation,
        user_confirmation: 'User clicked Export STL in the SimBase workbench.',
        ...(validated ? {} : { accept_failed_validation_reason: 'User exported from SimBase after validation did not pass; warning shown in the UI.' }),
      })
      if (!result.ok || !result.stl) throw agentError(result, 'Topology Agent could not finalise the part.')
      mergeData({ final: result })
      const anchor = document.createElement('a')
      anchor.href = agentFileUrl(data.runId, 'final_stl')
      anchor.download = `SimBase_${preset}_${data.runId}.stl`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      if (tokenRef.current === token) setStage('done')
    } catch (error) {
      if (tokenRef.current !== token) return
      setMessage(error instanceof Error ? error.message : 'Could not export the STL.')
      setStage('ready')
    }
  }

  const coloredGeometry = useMemo(() => {
    if (!agentModel) return null
    if (colorMode === 'stress' && colorField?.face_values?.length) {
      return colorGeometryByFaceValues(agentModel.geometry, colorField.face_values, colorField.p99_mpa ?? colorField.max_mpa ?? 1)
    }
    return agentModel.geometry
  }, [agentModel, colorField, colorMode])

  return {
    status,
    refreshStatus,
    preset,
    choosePreset,
    resolution,
    setResolution,
    volumePct,
    setVolumePct,
    stage,
    busy,
    progress,
    data,
    agentModel,
    colorField,
    colorMode,
    setColorMode,
    coloredGeometry,
    message,
    run,
    stop,
    exportDesign,
    setMessage,
  }
}
