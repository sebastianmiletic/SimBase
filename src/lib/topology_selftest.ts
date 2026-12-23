import { MATERIAL_BY_ID } from './materials'
import { runTopologyDesign } from './topology'

async function main() {
  const started = Date.now()
  const result = await runTopologyDesign({
    loadN: 120, lengthMm: 90, heightMm: 50, thicknessMm: 14,
    volumeFraction: 0.3, targetSF: 2.0, nelx: 48, material: MATERIAL_BY_ID['pa-cf-printed'],
  }, (progress, iteration) => { if (iteration % 10 === 0) console.log('progress', iteration, (progress * 100).toFixed(0) + '%') })
  console.log('Topology result', {
    grid: result.gridLabel, active: result.activeCount, volumeActual: result.volumeFractionActual.toFixed(3),
    massG: result.massG.toFixed(1), deflectionMm: result.deflectionMm.toFixed(3), stiffness: result.stiffnessNmm.toFixed(0),
    maxStressMPa: result.maxStressMPa.toFixed(2), p99StressMPa: result.p99StressMPa.toFixed(2), SF: result.safetyFactor.toFixed(2),
    feasible: result.feasible, iterations: result.iterations, convergence: result.convergence.toFixed(4), triCount: result.geometry.getAttribute('position').count / 3,
    ms: Date.now() - started,
  })
  console.log('compliance history', result.complianceHistory.slice(0, 3).map((v) => v.toExponential(2)).join(' → '), '…', result.complianceHistory.slice(-3).map((v) => v.toExponential(2)).join(' → '))
  if (!Number.isFinite(result.massG) || result.activeCount < 5) throw new Error('topology failed')
}
main().catch((e) => { console.error(e); process.exit(1) })
