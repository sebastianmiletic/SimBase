# Topology Agent 3D backend

SimBase uses **[sertouhaytam-hub/topology-agent](https://github.com/sertouhaytam-hub/topology-agent)** (MIT) as its real 3D generative-design engine.

Pinned submodule: `vendor/topology-agent` at commit `3a9eb2efec47e05b7383000d4f7c97cce48e8a9b` (v0.1.0.dev0).

## Why

Anton is a Blender/Taichi add-on. Topology Agent is a self-contained Python engine with a local web API and the complete 3D generative workflow SimBase needs:

| Step | Real method |
| --- | --- |
| Design space | 3D voxel grid over a box; keep-solid/keep-void regions; supports; one or multiple load cases |
| Optimisation | SIMP minimum compliance on **8-node hexahedra**, density filter, Heaviside projection with β-continuation, optimality-criteria update |
| Linear solve | pyamg algebraic-multigrid preconditioned CG (or direct solve for small problems) |
| Surface | Marching cubes, volume correction, Taubin smoothing, exact keep-solid/keep-void Boolean restoration with `manifold3d`, watertightness checks |
| Validation | The smoothed STL is voxelised and re-analysed: stress safety factor, displacement, geometry connectivity, volume error, compliance fidelity; writes `fields.vtu` |
| Printability | Overhang/support estimate over candidate orientations, build height, thin-wall and enclosed-void checks |
| Export | Oriented final STL and Markdown validation report |

The examples include a 3D cantilever, wall bracket, motor mount (two load cases) and MBB beam (symmetry).

## Integration architecture

```text
bin/simbase.mjs
  └─ npm run build → dist/
  └─ vendor/topology-agent/.venv/bin/python backend/server.py --port <free> --dist dist/
       ├─ /ta/*                  upstream Topology Agent Starlette API (mounted unchanged)
       ├─ /api/simbase/status    backend health/version
       ├─ /api/simbase/surface-colors/{run}/{attempt}   real validation stress → STL faces
       └─ /*                     SimBase static app (dist)
```

- SimBase fetches the upstream API through `/ta/api/service/<name>` with the required `X-Topology-UI: 1` header.
- `src/hooks/useAgentDesign.ts` drives the workflow:
  `get_example → create_run → build_domain → approve_spec → start_optimization → job_status → extract_surface → start_validation → job_status → check_print → get_run_summary`, then `finalize` only when the user clicks **Export final STL**.
- Runs are stored in `.simbase-runs/` inside the project (`TOPOLOGY_RUNS_DIR`). The directory is git-ignored.
- `bin/simbase.mjs` launches the Python backend when the submodule environment exists; otherwise it falls back to the static Vite preview and the Generative tab clearly reports that the backend is offline.
- `npm run dev` proxies `/ta` and `/api/simbase` to `127.0.0.1:8765`; run `backend/server.py --port 8765 --dist dist` separately when using dev mode.

### 3D stress colours

The upstream engine does not export per-vertex STL colours. SimBase adds one read-only endpoint:

1. Read the **real** validation field `attempts/NN/validation/fields.vtu` (`von_mises`, MPa) written by Topology Agent.
2. Map each STL triangle centroid to its nearest validation element centre with `scipy.spatial.cKDTree`.
3. Average the mapped value at shared geometric vertices.
4. Normalise to the surface **p99** (clamped) and apply the blue → cyan → teal → amber → orange scale in the browser.

The colour legend reports the actual p99 cap and the inspector reports the true maximum. Mono mode uses the unmodified grey material. No colour value is synthetic.

## Setup

Requirements: macOS/Linux, Node 20+, [`uv`](https://docs.astral.sh/uv/), git, and the Python version pinned by Topology Agent (3.11/3.12; `uv` installs it).

```sh
npm install
npm run setup:agent   # git submodule update --init --recursive && uv sync
simbase               # builds dist, starts the Python backend + UI
```

`setup:agent` created `vendor/topology-agent/.venv` (~279 MB). `simbase` uses that environment directly; no separate Python install step is needed.

To update Topology Agent:

```sh
git submodule update --remote vendor/topology-agent
npm run setup:agent
```

## Verified on this machine

- Submodule installed at v0.1.0.dev0; imports (numpy, scipy, pyamg, scikit-image, trimesh, manifold3d) verified.
- **CLI**: `uv run topology run examples/cantilever.json --resolution coarse --yes` → converged in 205 iterations, mass 112.03 g, SF 7.062, displacement 0.2283 mm, all checks pass.
- **Browser end-to-end (SimBase)**: Cantilever preset, coarse, 30% material → 9,216 elements, 205 iterations, 112 g, SF 7.06, displacement 0.228 mm, surface p99 stress 47.1 MPa; validation checks passed; 3D stress/mono colour toggle; downloaded oriented final STL and report endpoint worked; zero console errors.
- A coarse run took about 2.5–4.5 minutes on the M4 laptop / browser environment. Full resolution is substantially slower; use coarse as a preview.

## Honest limitations

- Topology Agent is linear, static, small-deformation, isotropic **screening**, not certified engineering analysis. It does not model layer anisotropy, fatigue, buckling, contact, large deformation or thermal effects.
- Library material values are typical values; replace with datasheet values for real decisions.
- `Full` resolution can take a long time and is not exercised by the automated smoke test; the confirmed run is coarse.
- The 3D stress colours are mapped from validation voxels to surface triangles and averaged at vertices; they are a visualisation of the validation field, not a higher-resolution stress solution.
- The static GitHub Pages deployment cannot execute Python. On that public URL the Generative tab reports the backend as offline; run `simbase` locally for real 3D designs.
- Validation failure still allows export only after the user explicitly clicks Export; the UI shows the failed checks and records the accepted reason in the run state.

## Attribution / license

- [Topology Agent](https://github.com/sertouhaytam-hub/topology-agent) — MIT © Haytam_Sertou.
- Research basis cited by the project: Sigmund 99-line code, Andreassen et al. 88-line code, Liu & Tovar 3D code.
- SimBase integration code in this repository is MIT.
