# SimBase — Engineering Platform Roadmap

This roadmap separates **working numerical features** from staged integrations that require solver runtimes. No feature is marked working until its solver is executed and benchmarked.

## Stage status

| Stage | Scope | State |
| --- | --- | --- |
| 0 | Audit, environment verification, storage cleanup | **Done** (`docs/AUDIT.md`) |
| 1 | Geometry engine, multi-format import, bodies, selection, mesh health, professional workbench UI | **Implemented and tested** (see limitations in audit) |
| 2 | Gmsh volumetric meshing + mesh quality + material database expansion | **Planned / not started** |
| 3 | CalculiX linear/nonlinear FEA, point-wise results, deformations | **Planned / not started** |
| 4 | OpenFOAM-14 laminar CFD, fluid domains, boundaries, actual fields/streamlines | **Planned / not started** |
| 5 | Turbulence, transient CFD, advanced transport | **Planned / not started** |
| 6 | 3D topology optimisation with re-analysis | **Partially delivered:** Topology Agent 3D SIMP (8-node hex, pyamg, marching cubes/Taubin, validation and print checks) integrated; imported-CAD design domains, stress constraints and MMA remain planned |
| 7 | Thermal, modal, buckling, contact, calculator suite expansion | **Planned / not started** |
| 8 | Solver job orchestration, caching, projects, report export, benchmarking | **Partially planned** |

## Stage 1 — Geometry foundation (this release)

Delivered:
- STL/OBJ/PLY/3MF/GLTF/GLB via three.js loaders.
- STEP/IGES through `occt-import-js` WASM (OCCT) with multi-body output.
- Component browser: visibility, isolation, selection.
- Mesh health: boundary/non-manifold edges, degenerate triangles, shells, watertightness; weld/clean repair.
- Object/face/edge/vertex mesh selection with coordinates, triangle/edge IDs and dimensions.
- Real flow, strength and SIMP topology studies preserved; no fake results introduced.

Next Stage 1 repairs:
- B-rep topology from OCCT (face/edge IDs) instead of triangle-level IDs.
- Self-intersection/interference detection.
- Unit selector (mm/m/in) and optional scale normalization.
- Save/load project files (`.simbase`) and undo/redo history.
- Explicit per-study component selection for flow domains.

## Stage 2 — Meshing and materials

Planned implementation:
- Python backend (`FastAPI`) with job queue; browser stays frontend.
- `gmsh` Python API / `meshio` for STEP→surface mesh→tetrahedral volume mesh.
- Coarse/medium/fine/custom size fields; boundary-layer option; local refinement.
- Mesh quality filters (gamma, Jacobian, aspect ratio, min/max edge).
- Material database expanded: Al 6061-T6, Al 7075-T6, SS304, SS316, mild steel, Ti-6Al-4V, ABS, PLA, PETG, nylon, PA-CF, CFRP transverse/isotropic options, custom material editor.
- Acceptance tests: volume conservation, boundary count, minimum quality vs sizing.

## Stage 3 — Structural FEA

- Integrate CalculiX (`ccx`) through backend subprocess adapters (Docker or ARM64 build once disk is expanded).
- Static linear elastic, modal, buckling, thermal-stress and selected nonlinear analyses.
- Loads: force, pressure, gravity, torque, applied displacement; fixed supports; contact regions.
- Result extraction to node/element fields: displacement, strain, stress tensors, von Mises, principal stresses, safety factor.
- Viewport picking of actual mesh nodes/elements with pinned numerical inspector.
- Benchmarks: cantilever beam deflection (analytical), tension bar, plate with hole (Kirsch), bending, modal frequencies; convergence with mesh density.

## Stage 4 — Laminar CFD

- OpenFOAM-14 primary via Docker/Colima when disk allows; SU2 secondary.
- Fluid-domain extraction from internal/external selections; inlet/outlet/wall assignment with manual correction.
- Mesh adapters from Stage 2; boundary layers.
- Steady incompressible laminar solver; pressure/velocity boundary conditions; fluid library (water, air, oil, butane vapour, custom).
- Results: velocity magnitude/vectors, pressure, density, temperature, streamlines, vorticity, separation, pressure drop; cut planes; animated transient later.
- Benchmarks: lid-driven cavity (Ghia et al.), Hagen–Poiseuille pipe, channel flow, cylinder drag/Strouhal. Record residuals, mesh sensitivity and errors.
- Keep current browser axisymmetric flow bench as a clearly-labelled screening tool; do not represent it as OpenFOAM.

## Stage 5 — Advanced CFD and thermal

- Turbulence models (k-ω SST, k-ε), transient PIMPLE, heat transfer, buoyancy; thermal conduction/convection.
- Proper residual/convergence monitor and solver logs in bottom panel.
- Validation only with actual solver runs; failures shown, never substituted with synthetic fields.

## Stage 6 — True 3D generative design

- Current 3D engine is Topology Agent (MIT submodule): SIMP on 8-node hexahedra, β-continuation, pyamg, smooth STL, voxel re-analysis, print checks and real validation-stress colours.
- Next: allow arbitrary imported CAD design domains/non-design regions, multiple materials, stress/displacement constraints, local full-resolution performance improvements and stronger manufacturing constraints.
- Add 3D SIMP/MMA via TopOpt.jl service or a Python/Julia optimiser adapter.
- Imported design domain with non-design regions, supports and load cases.
- Objectives: min compliance/mass, stress/displacement constraints; multiple load cases; symmetry/extrusion/minimum-member/manufacturing constraints.
- Re-analyse every candidate with the structural solver (CalculiX); export STL and STEP when reliable.
- Benchmarks: 2D cantilever/MBB compliance, 3D bracket, mesh-independence, volume constraint accuracy.

## Stage 7 — Additional tools

- Modal, buckling, thermal, fatigue (later).
- Analytical calculator suite: Reynolds, flow rate, pressure drop, stress/strain, beam deflection, factor of safety, mass, second moment of area.
- Clearly label calculators vs numerical solvers.

## Stage 8 — Operations and verification

- Background jobs, cancellation, progress, solver logs, residual plots, result cache, project save/reopen.
- Benchmark reports under `docs/benchmarks` with solver version, mesh, error, convergence history.
- CI: typecheck/build, geometry parsing tests, solver smoke tests, Playwright interaction tests.
- UI: view cube, selection highlights, bottom solver console, project tree, result tables.

## Environment decisions

- OpenFOAM/CalculiX cannot be fetched/run until Docker is running and at least ~40–60 GiB free disk is available (current free space is ~12 GiB after safe cleanup).
- Gmsh may be installable as a smaller native dependency first; establish backend/job architecture before adding heavy containers.
- Apple Silicon: prefer ARM64 native tools where available; otherwise x86/ARM Docker under Colima with explicit resource limits.
