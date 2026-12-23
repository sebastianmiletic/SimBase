import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseModelBuffer } from '../src/lib/mesh'
import { runAxisymmetricFlow, type FlowAxis } from '../src/lib/flow'

const files = [
  '/Users/sebastianmiletic/Coding/saber/laminar_chamber_body.stl',
  '/Users/sebastianmiletic/Coding/saber/laminar_chamber_assembly.stl',
  '/Users/sebastianmiletic/Coding/saber/nozzle_ref_metal_only.stl',
  '/Users/sebastianmiletic/Coding/saber/flame_arrestor_ref_metal_only.stl',
  '/Users/sebastianmiletic/Coding/saber/inlet_cap.stl',
  '/Users/sebastianmiletic/Coding/saber/top_cap.stl',
  '/Users/sebastianmiletic/Downloads/3d print/Tri Stage Nozzle Assembled.stl',
  '/Users/sebastianmiletic/Coding/saber/tri_stage_user_design_review/stage3_finned_cap.stl',
  '/Users/sebastianmiletic/Coding/saber/tri_stage_burner_visual_replica/parts/brass_upper_barrel.stl',
  '/Users/sebastianmiletic/Coding/saber/tri_stage_burner_visual_replica/parts/brass_cooling_collar.stl',
]

async function main() {
  for (const file of files) {
    const name = path.basename(file)
    try {
      const bytes = readFileSync(file)
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
      const t0 = Date.now()
      const model = await parseModelBuffer(buffer, name)
      let best: string | null = null
      let bestAxis: FlowAxis | null = null
      const errors: string[] = []
      for (const axis of ['z', 'x', 'y'] as FlowAxis[]) {
        try {
          const flow = runAxisymmetricFlow(model.geometry, model.stats, { qLpm: 0.1, temperatureC: 20, axis, nr: 44, nz: 104 })
          if (!Number.isFinite(flow.dpPa) || flow.dpPa <= 0) continue
          best = `axis ${axis}: Δp ${flow.dpPa.toFixed(3)} Pa, peak ${flow.peakSpeedMmS.toFixed(0)} mm/s, Re(min area) ${flow.minAreaRe.toFixed(0)}, minArea ${flow.minAreaMm2.toFixed(2)} mm², ${flow.iterations} CG`
          bestAxis = axis
          break
        } catch (e) {
          errors.push(`${axis}: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
      console.log(`${name.padEnd(44)} ${model.stats.triangles.toString().padStart(7)} tris ${model.stats.size.x.toFixed(1)}×${model.stats.size.y.toFixed(1)}×${model.stats.size.z.toFixed(1)} mm, ${model.stats.volumeMm3.toFixed(0)} mm³, ${Date.now() - t0} ms`)
      console.log(best ? `  ✓ ${best}` : `  – no axial through-channel on source planes (${errors.length} axes rejected)`)
    } catch (e) {
      console.log(`✗ ${name}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
}
main().catch((e) => { console.error(e); process.exit(1) })
