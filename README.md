# SimBase

A local-first engineering workbench for **geometry preparation, axisymmetric laminar flow, butane-vapour properties, pressure-vessel screening and real 3D generative design**. Import STL, OBJ, PLY, 3MF, GLTF/GLB, STEP or IGES; inspect bodies and mesh health; solve a reduced-order flow field; and generate a smooth, validated, stress-coloured 3D part through **Topology Agent**.

> **Stage 1 status:** geometry engine + transparent top-bar workbench UI + **Topology Agent 3D backend** are implemented. Real 3D generative design requires the local Python backend (`npm run setup:agent`, then `simbase`); the static GitHub Pages demo cannot execute it. General 3D CFD (OpenFOAM/SU2), CalculiX FEA and Gmsh meshing are not yet installed/working on this machine — see [docs/AUDIT.md](docs/AUDIT.md) and [docs/ROADMAP.md](docs/ROADMAP.md). No unavailable solver is represented with synthetic data.

**Live demo (static UI):** https://sebastianmiletic.github.io/SimBase/ — geometry, flow and strength work online; 3D generative design needs `simbase` locally.

![SimBase generative design](docs/screenshots/05-generative.png)

## What works

- **Import 10 formats:** STL, OBJ, PLY, 3MF, GLTF, GLB, STEP, STP, IGES, IGS. STEP/IGES are tessellated in-browser with OpenCascade WASM. Files stay local.
- **Geometry engine:** multi-body component tree, hide/isolate, weld & clean repair, mesh diagnostics (boundary edges, non-manifold edges, degenerate triangles, connected shells, watertightness), volume/area/envelope, material mass estimates.
- **Mesh selection:** Object / Face / Edge / Vertex picking with local coordinates, triangle/edge IDs and dimensions. Selection is triangle-mesh level, not CAD B-rep topological naming.
- **Laminar flow on an imported body.** Extracts a radial–axial slice through the solid, detects the internal through-channel, and solves incompressible Darcy pressure with a conjugate-gradient solver on a finite-volume grid.
  - Local permeability follows the exact **Hagen–Poiseuille** radial profile: tube `k(r)=(R²−r²)/4`, annulus `k(r)=[R_o²−r²−(R_o²−R_i²)ln(R_o/r)/ln(R_o/R_i)]/4`.
  - Outputs pressure drop, peak/mean pore speed, minimum flow area, area-based Reynolds number, CG iterations/residual, a slice heat-map and an optional 3D cutaway flow overlay.
- **Butane property model.** Vapour pressure from a Lee–Kesler/Pitzer correlation, ideal-gas vapour density, temperature-dependent liquid density and dynamic viscosity, specific heat, latent heat, lower heating value, safety-relevant saturation pressure.
- **Flame / orifice screen.** Roper circular-port laminar diffusion-flame height, burn time from 30 g, mass flow, and Re/flow regime for 0.5, 1, 2, 4, 5.2 and 8 mm orifices at the selected flow and temperature.
- **Strength bench.** Printed **PA-CF** versus Al 6061-T6, Brass C360 and SS 316:
  - thin-wall pressure-vessel screen using butane saturation pressure (gauge) → hoop, axial and von Mises stress, effective-yield safety factor;
  - tensile-coupon check from force / cross-section;
  - electrostatic/process note per material and imported-model mass.
- **Real 3D generative design — [Topology Agent](https://github.com/sertouhaytam-hub/topology-agent).** Local Python backend using SIMP on 8-node hexahedra, β-continuation, pyamg, marching cubes, Taubin smoothing, watertight STL, voxel re-analysis and printability checks. Presets: cantilever, wall bracket, motor mount (two load cases), MBB beam. The 3D viewer is coloured by the **real validation von Mises field mapped onto the STL surface** (linear static screening; p99-capped scale, Mono toggle), with density/stress validation images, check list, oriented STL export and validation report. See [docs/TOPOLOGY_AGENT.md](docs/TOPOLOGY_AGENT.md).
- **Clean top-bar UI.** Transparent frosted-glass top navigation, full-viewport 3D stage, floating translucent inspector, component browser, 3D run progress, real stress-colour legend and responsive mobile layout — no sidebar.

## Screens

| Geometry | 3D generative — progress | 3D generative — validated result |
| --- | --- | --- |
| ![Geometry](docs/screenshots/02-model.png) | ![Generative progress](docs/screenshots/08-generative-progress.png) | ![Generative stress](docs/screenshots/05-generative.png) |

## Run locally

```sh
npm install
npm run setup:agent      # init the Topology Agent submodule + uv sync (first time only)
npm run dev              # Vite dev server; see docs/TOPOLOGY_AGENT.md for backend on :8765
npm test                 # flow, butane and SIMP topology self-tests
npm run test:lightsaber  # optional local regression against local lightsaber/chamber STL files
npm run build            # production build in dist/
npm run preview          # static preview only (no 3D backend)
```

**Requirements for 3D generative design:** [`uv`](https://docs.astral.sh/uv/) + git + ~300 MB for the Python environment. The Python engine lives in the MIT-licensed [Topology Agent](https://github.com/sertouhaytam-hub/topology-agent) submodule; integration details and limits are in [docs/TOPOLOGY_AGENT.md](docs/TOPOLOGY_AGENT.md).

### Launch with the `simbase` command

```sh
npm link           # once, from this folder (creates the global `simbase` command)
simbase            # rebuilds, stops a previous local server, starts Python + UI, opens browser
```

`simbase` serves only on `127.0.0.1` / `localhost`, picks the next free port if 4173 is busy, and opens the app in your default browser. When the Topology Agent environment is present it starts `backend/server.py` (static UI + real 3D engine API); otherwise it falls back to a static preview and the Generative tab shows setup instructions. Set `SIMBASE_PORT=4180` to choose a port, `SIMBASE_NO_OPEN=1` to skip opening the browser, or `SIMBASE_STATIC=1` to force static preview. Stop it with `Ctrl+C`.

Sample model: `public/samples/demo-nozzle.stl` — an axisymmetric stepped nozzle with a 1.2 → 2.5 → 1.6 mm radius bore and a 48 mm length. Use **Load demo** in the app.

## Regression tests

`npm test` runs the headless flow/thermo self-test and the SIMP topology self-test. `npm run test:lightsaber` is an optional local regression that imports existing lightsaber/nozzle STL files from the author's machine and checks axisymmetric flow on each available through-channel; it also verifies that solid caps and flame-arrestor plates are rejected when no bore exists. The current regression passes for the demo nozzle, `Tri Stage Nozzle Assembled.stl`, laminar chamber body/assembly, caps, collar and barrel; the perforated flame arrestor is correctly rejected because no centre-plane through-bore exists.

## Import guidance

- Use a **single closed STL/OBJ** in millimetres with a through-bore.
- The flow bench assumes an **axisymmetric body aligned with the selected flow axis** (Z by default). It samples the plane through the model centre perpendicular to the chosen radial coordinate.
- The slice masks out solid walls, keeps the internal fluid regions and solves on the radial half-plane; it is not a general 3D CFD mesh.
- Custom/odd geometry may show `No through-channel found`; change the flow axis or supply a simpler single-solid body.

## Model limitations

This is a **concept-screening workbench**, not a certified CFD or FEA package.

- Flow uses reduced-order axisymmetric Darcy flow; radial flow, inertia, turbulence, compressibility, multiphase flashing, free surfaces and combustion are not solved. The local permeability is calibrated to Poiseuille profiles and is most trustworthy for slender through-bores.
- Roper flame height is an empirical free-jet estimate; it does not model a screen, co-flow shroud, confinement or soot. The well-known tension between needle-scale orifices and a tall laminar flame is shown directly in the orifice table.
- Pressure-vessel stress is thin-wall membrane theory; it ignores openings, threads, layer lines, creep, buckling and stress concentrations. Printed PA-CF uses a 0.55 effective-strength knockdown; verify with coupons in the real print orientation.
- Generative design is a **3D linear-static SIMP screening tool** supplied by Topology Agent: 8-node hex elements, density filter, β-continuation/projection, pyamg solve, marching cubes/Taubin surface, re-analysis and print checks. It is not certified FEA and ignores layer anisotropy, fatigue, buckling, contact, thermal effects and large deformation. Coarse runs take ~2.5–4.5 min on this laptop; full resolution is slower. Surface colours map the real validation von Mises field from voxels to triangle centroids and average at shared vertices; the scale is p99-capped. Validate the exported STL with the real load case and physical tests. The static GitHub Pages demo cannot run the Python engine; use `simbase` locally.
- Material values are typical screening values, not design allowables. Static guidance is qualitative; validate surface resistance/continuity and ground paths.

## Roadmap

- Full 3D laminar Navier–Stokes / immersed-boundary solver and mesh adaptivity.
- Multiphase butane vaporisation / flashing and phase-distribution model.
- Co-flow shroud, preheat vaporiser, fin thermal resistance and hydrostatic fill/overfill calculators.
- FEA-style stress screening on imported geometry and stress-constrained topology optimisation on user-imported CAD domains.
- Test log/report export and shareable project files.

## Project layout

```text
src/App.tsx                 workbench UI and state
src/components/Viewer.tsx   three.js / R3F viewport
src/components/FlowField.tsx 2D slice canvas
src/lib/butane.ts           butane properties, Roper, orifice table, vessel stress
src/lib/materials.ts        printed / metal material cards
src/lib/mesh.ts             STL/OBJ/PLY/3MF/GLTF/GLB + STEP/IGES OCCT import, diagnostics, repair
src/lib/flow.ts             axisymmetric slice extraction + CG flow solver
src/lib/topology.ts         browser SIMP 2D benchmark/self-test (Stage 1 reference)
src/lib/agent.ts            Topology Agent client, preset metadata, real stress colour mapping
src/hooks/useAgentDesign.ts workflow state machine, progress, stop, export
backend/server.py           local server: static dist + /ta upstream API + stress-field colours
vendor/topology-agent/      MIT Topology Agent submodule (real 3D engine)
scripts/setup-topology-agent.sh  one-time submodule + uv environment setup
src/lib/selftest.ts         headless numerical smoke test
src/lib/topology_selftest.ts SIMP topology + STL smoke test
scripts/lightsaber_regression.ts  optional local STL regression
docs/TOPOLOGY_AGENT.md     Topology Agent integration, setup, colours and limits
public/samples/             demo nozzle STL
```

## Stage 1 verification

- `npm run build` passes with OCCT WASM bundled.
- `npm test` passes flow/thermo and 2D SIMP-reference tests.
- **Topology Agent end-to-end browser run:** Cantilever preset, coarse 3D, 30% material → 9,216 hex elements, 205 iterations, 112 g, SF 7.06, max displacement 0.228 mm, all five validation checks passed, real stress-coloured 3D model, oriented STL export and report link worked; zero console errors. Full details and limits in [docs/TOPOLOGY_AGENT.md](docs/TOPOLOGY_AGENT.md).
- Multi-body STEP assembly import verified: 10 named bodies, selection, hide and health report.
- 3MF, OBJ, PLY and STL import verified; demo nozzle remains watertight.

## License

MIT © 2026 Sebastian Miletic
