import { useEffect, useRef } from 'react'
import type { FlowResult } from '../lib/flow'
import { speedColor } from '../lib/flow'

function rgba(t: number, alpha = 1): string {
  const c = speedColor(t)
  return `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${alpha})`
}

export function FlowField({ flow, height = 236 }: { flow: FlowResult; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    const cssWidth = canvas.clientWidth || 260
    canvas.width = Math.round(cssWidth * dpr)
    canvas.height = Math.round(height * dpr)
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#0f171d'
    ctx.fillRect(0, 0, cssWidth, height)
    const pad = 10
    const plotW = cssWidth - pad * 2
    const plotH = height - pad * 2
    const max = Math.max(flow.peakSpeedMmS, 1e-6)
    const min = Math.max(max * 0.02, 0.2)
    const logSpan = Math.log(max / min)
    const cw = plotW / flow.nr
    const ch = plotH / flow.nz
    for (let j = 0; j < flow.nz; j++) {
      for (let i = 0; i < flow.nr; i++) {
        const id = j * flow.nr + i
        if (!flow.active[id]) continue
        const v = flow.speedMmS[id]
        const t = logSpan > 0 ? Math.log(Math.max(v, min) / min) / logSpan : 0.4
        ctx.fillStyle = rgba(t)
        ctx.fillRect(pad + i * cw, pad + (flow.nz - 1 - j) * ch, Math.ceil(cw) + 0.4, Math.ceil(ch) + 0.4)
      }
    }
    ctx.strokeStyle = 'rgba(255,255,255,.16)'
    ctx.lineWidth = 1
    ctx.strokeRect(pad, pad, plotW, plotH)
  }, [flow, height])

  return (
    <div className="flow-field">
      <canvas ref={ref} style={{ height, width: '100%' }} aria-label="Axisymmetric flow speed field" />
      <div className="flow-legend">
        <span>slow</span>
        <div className="flow-ramp" />
        <span>{flow.peakSpeedMmS.toFixed(0)} mm/s</span>
      </div>
    </div>
  )
}
