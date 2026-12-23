# SimBase

A local-first engineering workbench for **geometry preparation, axisymmetric laminar flow, butane-vapour properties, pressure-vessel screening and Anton-style generative design**. Import STL, OBJ, PLY, 3MF, GLTF/GLB, STEP or IGES; inspect bodies and mesh health; select mesh objects, faces, edges and vertices; solve a reduced-order flow field; and generate a coloured topology-optimised solid.

> **Stage 1 status:** geometry engine + transparent top-bar workbench UI + Anton-style coloured generative design are implemented. General 3D CFD (OpenFOAM/SU2), CalculiX FEA and Gmsh meshing are not yet installed/working on this machine — see [docs/AUDIT.md](docs/AUDIT.md) and [docs/ROADMAP.md](docs/ROADMAP.md). No unavailable solver is represented with synthetic data.

**Live demo:** https://sebastianmiletic.github.io/SimBase/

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
- **Generative design — Anton-style narrow-band SIMP.** A 2D plane-stress Q4 cantilever domain is optimised with density filtering, SIMP penalisation, optimality-criteria updates and, after the initial iterations, a moving narrow band around the solid/void interface (adapted from [Anton](https://github.com/senthurayyappan/anton) — see [docs/ANTON.md](docs/ANTON.md)). Thresholded topology is extruded to depth as a voxel-boundary STL. The 3D model is coloured by real **density** or **element-centroid von Mises stress** (blue → teal → amber → orange); Mono is available too. Reports mass, stiffness, tip deflection, peak stress, safety factor and narrow-band cell count.
- **Clean top-bar UI.** Transparent frosted-glass top navigation, full-viewport 3D stage, floating translucent inspector, component browser, colour legend and responsive mobile layout — no sidebar.

## Screens

| Geometry | Generative — density | Generative — stress |
| --- | --- | --- |
| ![Geometry](docs/screenshots/02-model.png) | ![Generative density](docs/screenshots/05-generative.png) | ![Generative stress](docs/screenshots/08-generative-stress.png) |

## Run locally

```sh
npm install
npm run dev        # Vite development server
npm test           # flow, butane and SIMP topology self-tests
npm run test:lightsaber  # optional local regression against local lightsaber/chamber STL files
npm run build      # production build in dist/
npm run preview    # serve dist/
```

### Launch with the `simbase` command

```sh
npm link           # once, from this folder (creates the global `simbase` command)
simbase            # rebuilds, stops a previous SimBase preview, starts localhost and opens it
```

`simbase` serves only on `127.0.0.1` / `localhost`, picks the next free port if 4173 is busy, and opens the app in your default browser. Set `SIMBASE_PORT=4180` to choose a port or `SIMBASE_NO_OPEN=1` to skip opening the browser. Stop it with `Ctrl+C`.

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
- Generative design is a browser-native 2D Anton-style narrow-band SIMP adaptation (Q4 plane stress, density filter r = 1.5, SIMP p = 3, OC update, narrow interface band). It is not the Blender/Taichi Anton add-on and does not yet use implicit/metaball surfaces; it extrudes a thresholded voxel field. Density/stress colours are computed from the real fields. Stress is an element-centroid screen, not full 3D FEA; the material budget is the active optimisation constraint and the safety factor is a post-check. Validate the exported STL with the real load case and physical test.
- Material values are typical screening values, not design allowables. Static guidance is qualitative; validate surface resistance/continuity and ground paths.

## Roadmap

- Full 3D laminar Navier–Stokes / immersed-boundary solver and mesh adaptivity.
- Multiphase butane vaporisation / flashing and phase-distribution model.
- Co-flow shroud, preheat vaporiser, fin thermal resistance and hydrostatic fill/overfill calculators.
- FEA-style stress screening on imported geometry, stress-constrained topology optimisation and smooth iso-surface extraction.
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
src/lib/topology.ts         SIMP topology optimisation, voxel extrusion, STL export
src/lib/selftest.ts         headless numerical smoke test
src/lib/topology_selftest.ts SIMP topology + STL smoke test
scripts/lightsaber_regression.ts  optional local STL regression
docs/ANTON.md              Anton reference, browser adaptation and limits
public/samples/             demo nozzle STL
```

## Stage 1 verification

- `npm run build` passes with OCCT WASM bundled.
- `npm test` passes flow/thermo and SIMP topology tests.
- Multi-body STEP assembly import verified: 10 named bodies, selection, hide and health report.
- 3MF, OBJ, PLY and STL import verified; demo nozzle remains watertight.
- Full browser interaction test passed with zero console errors.

## License

MIT © 2026 Sebastian Miletic
