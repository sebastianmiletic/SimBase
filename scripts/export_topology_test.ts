import { writeFileSync } from 'node:fs'
import { MATERIAL_BY_ID } from '../src/lib/materials'
import { runTopologyDesign, topologyToAsciiStl } from '../src/lib/topology'
async function main() {
  const r = await runTopologyDesign({ loadN: 120, lengthMm: 90, heightMm: 50, thicknessMm: 14, volumeFraction: 0.3, targetSF: 2, nelx: 48, material: MATERIAL_BY_ID['pa-cf-printed'] })
  writeFileSync('/tmp/simbase_topology_test.stl', topologyToAsciiStl(r, 'SimBase_test'))
  console.log('wrote', r.activeCount, 'active elements;', r.geometry.getAttribute('position').count / 3, 'triangles')
}
main()
