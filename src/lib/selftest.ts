import { readFileSync } from 'node:fs'
import { parseModelBuffer } from './mesh'
import { runAxisymmetricFlow } from './flow'
import { butaneProps, orificeTable, roperFlameHeightMm } from './butane'
import { MATERIAL_BY_ID } from './materials'
import { generateBracketCandidates } from './generative'

async function main() {
  const bytes = readFileSync(new URL('../../public/samples/demo-nozzle.stl', import.meta.url))
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  const model = await parseModelBuffer(buffer, 'demo-nozzle.stl')
  console.log('Mesh:', model.stats.triangles, 'triangles; volume', model.stats.volumeMm3.toFixed(1), 'mm3; bbox', model.stats.size)
  const flow = runAxisymmetricFlow(model.geometry, model.stats, { qLpm: 0.1, temperatureC: 20, axis: 'z', nr: 44, nz: 100 })
  console.log('Flow:', {
    dpPa: flow.dpPa.toFixed(3), peakMmS: flow.peakSpeedMmS.toFixed(1), meanMmS: flow.meanSpeedMmS.toFixed(1),
    minAreaMm2: flow.minAreaMm2.toFixed(2), re: flow.minAreaRe.toFixed(1), inletMm2: flow.inletAreaMm2.toFixed(2), outletMm2: flow.outletAreaMm2.toFixed(2),
    iterations: flow.iterations, residual: flow.residual,
  })
  if (!Number.isFinite(flow.dpPa) || flow.dpPa <= 0) throw new Error('Invalid flow result')
  const b = butaneProps(20)
  console.log('Butane 20C:', { psatBar: b.vaporPressureBar.toFixed(3), rhoAtm: b.rhoVaporAtm.toFixed(3), mu: b.muVapor.toExponential(3), nu: b.nuVaporAtm.toExponential(3), flameAt0_1: roperFlameHeightMm(0.1).toFixed(1) })
  console.log('Orifice rows:', orificeTable(0.1, 30).map((r) => `${r.diameterMm}mm Re=${r.reynolds.toFixed(0)} L=${r.flameHeightMm.toFixed(0)}`).join(' | '))
  const candidates = generateBracketCandidates({ loadN: 150, lengthMm: 80, widthMm: 35, targetSF: 2, material: MATERIAL_BY_ID['pa-cf-printed'] }, 4)
  console.log('Generative printed:', candidates.map((c) => `${c.ribs} ribs ${c.massG.toFixed(0)}g SF${c.safetyFactor.toFixed(1)} d${c.deflectionMm.toFixed(2)}`))
  const metal = generateBracketCandidates({ loadN: 150, lengthMm: 80, widthMm: 35, targetSF: 2, material: MATERIAL_BY_ID['al6061-t6'] }, 3)
  console.log('Generative metal:', metal.map((c) => `${c.ribs} ribs ${c.massG.toFixed(0)}g SF${c.safetyFactor.toFixed(1)} d${c.deflectionMm.toFixed(2)}`))
}
main().catch((e) => { console.error(e); process.exit(1) })
