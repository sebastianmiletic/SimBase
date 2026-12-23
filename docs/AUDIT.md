# SimBase — Repository Audit (Stage 1)

Date: 2026-12-23 · Host: macOS arm64, Apple M4, 16 GB RAM

## Existing architecture before Stage 1

| Layer | Implementation |
| --- | --- |
| Frontend | Vite 8, React 19, TypeScript 7 |
| 3D viewport | three.js 0.188 via `@react-three/fiber` + `@react-three/drei` |
| Model storage | In-memory `BufferGeometry` only; no project persistence |
| Geometry | STL and OBJ import via three.js loaders; single geometry path |
| Fluid engine | Browser-side axisymmetric Darcy finite-volume flow with local Hagen–Poiseuille permeability, CG linear solver, butane property model |
| Structural screening | Thin-wall pressure-vessel membrane stress, tensile coupon, material cards (PA-CF, Al 6061-T6, brass C360, SS 316) |
| Generative design | Browser-side 2D SIMP topology optimisation (Q4 plane stress, density filter, OC update) extruded to a voxel STL |
| Testing | `tsx` self-tests, Playwright browser checks, local lightsaber STL regression |
| Runtime | `simbase` global command builds and serves `dist/` on localhost (`vite preview`) |

## Defects and gaps found

1. **Geometry import was limited to STL/OBJ**, single-component only. No STEP/IGES/3MF/PLY/GLTF/GLB; no body list.
2. **No mesh diagnostics**: no boundary/non-manifold edge check, degenerate triangle count or shell count; no repair.
3. **No geometry selection**: no object/face/edge/vertex picking or coordinate readout.
4. **No component visibility/isolation** in the viewport.
5. **No project save/undo/redo**.
6. **No volumetric mesh generator** (no Gmsh/meshio integration).
7. **No real CFD engine** (no OpenFOAM/SU2); the existing flow model is reduced-order axisymmetric, not general Navier–Stokes.
8. **No real FEA engine** (no CalculiX or equivalent); strength tools are analytical screening calculations only, not full stress fields.
9. **Generative design is 2.5D only** (plane stress extruded voxel); no 3D TopOpt/MMA and no manufacturing constraints.
10. **No thermal, modal, buckling, contact or fatigue solvers**.
11. **No persistent project/solver job system**: everything runs in the browser; long jobs cannot yet be queued/cancelled externally.
12. **No local 3D stress inspection on imported geometry**; current selection exposes geometry coordinates and mesh element IDs only.

## Solver environment audit (verified on this machine)

| Dependency | State |
| --- | --- |
| Node 24.19.0 / npm 11.17 / Vite 8 | Installed |
| React 19 / three 0.188 | Installed |
| Python 3.14 | Installed; no VTK, PyVista, meshio, gmsh, scikit-fem, FEniCS |
| OpenCascade WASM (`occt-import-js` 0.0.23) | Installed, WASM 7.6 MB, validated with a 10-body STEP assembly |
| Docker CLI 29.4.3 | Installed, **daemon not running**, Colima stopped |
| OpenFOAM-14 | Not installed; no Homebrew formula; requires Docker/Colima or source build |
| SU2 | Not installed |
| CalculiX (`ccx`) | Not installed |
| Gmsh | Not installed (`brew` formula exists but not installed) |
| Julia / TopOpt.jl | Not installed |
| Available disk after cleanup | ~12 GiB free before adding new solver stacks |

### Feasibility conclusion

- A full OpenFOAM-14/SU2/CalculiX/TopOpt.jl stack **cannot be installed or executed in the current disk/daemon state**. Docker is stopped and was not pulled; pulling OpenFOAM + CalculiX images and building meshes would consume more space than is currently free.
- Browser geometry preparation and OpenCascade STEP/IGES tessellation are feasible and now work locally.
- Next solver stages should use a **separate Python job backend** (FastAPI + subprocess adapters) and install solvers incrementally after storage is expanded (recommended: ≥40–60 GiB free for Docker images, or native ARM64 Homebrew Gmsh + CalculiX if viable).
- The existing real numerical work (axisymmetric laminar flow, butane property model, SIMP topology, analytical vessel/coupon checks) is preserved and clearly separated from unavailable general CFD/FEA features.

## Stage 1 implemented in this pass

- 10 import formats: STL, OBJ, PLY, 3MF, GLTF, GLB, STEP, STP, IGES, IGS.
- STEP/IGES via OpenCascade WASM; multi-body assembly support.
- Component browser with visibility, isolate, show-all and selection.
- Mesh health report: watertight status, boundary edges, non-manifold edges, degenerate triangles, connected shells, edge length range.
- Weld/clean repair path for tessellated triangle meshes.
- Object / Face / Edge / Vertex mesh picking with local coordinates, element IDs, triangle area and edge length readout.
- Updated import UI and accepted formats; preserved flow, strength and SIMP topology studies.
- Regression tests passed on demo nozzle, multi-body STEP assembly, 3MF, OBJ, PLY and lightsaber STL files.
- UI refreshed using Toolkit reference: transparent top-bar navigation (no sidebar), full-viewport transparent Canvas, floating glass inspector, mobile layout.
- Generative design replaced with the real **Topology Agent** 3D engine (MIT submodule): 8-node hex SIMP, pyamg, marching cubes/Taubin surface, voxel re-analysis, print checks, oriented STL/report export, progress/stop and real validation-stress colours mapped onto the 3D surface. See `docs/TOPOLOGY_AGENT.md`.
- Local launcher now runs `backend/server.py` (static UI + Topology Agent API) with static-preview fallback.

## Honest Stage 1 limitations

- STEP/IGES are tessellated triangulations; original B-rep face/edge IDs and NURBS are not preserved.
- Face/edge/vertex selection is **triangle-mesh selection**, not CAD topological naming.
- Interference/self-intersection detection is not implemented; diagnostics cover open, non-manifold and degenerate edges/triangles.
- Units are assumed millimetres (OCCT input is requested in mm; GLTF/GLB spec units are not auto-scaled).
- Flow on multi-body assemblies uses the combined slice; reliable flow still needs a single through-bore body.
