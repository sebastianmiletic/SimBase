#!/usr/bin/env python3
"""SimBase local server: static Vite app + Topology Agent API.

The Python side reuses the unmodified Topology Agent service and its local Starlette API
(mounted at /ta). One extra read-only endpoint maps Topology Agent's validation stress
field onto the tessellated STL faces so SimBase can colour the 3D model with real results.

Run through `simbase` (recommended) or:
  vendor/topology-agent/.venv/bin/python backend/server.py --port 4173
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
os.environ.setdefault("TOPOLOGY_RUNS_DIR", str(ROOT / ".simbase-runs"))

import anyio  # noqa: E402
from starlette.applications import Starlette  # noqa: E402
from starlette.requests import Request  # noqa: E402
from starlette.responses import JSONResponse  # noqa: E402
from starlette.routing import Mount, Route  # noqa: E402
from starlette.staticfiles import StaticFiles  # noqa: E402

from topology_agent import __version__  # noqa: E402
from topology_agent import runs  # noqa: E402
from topology_agent.runs import RunError  # noqa: E402
from topology_agent.webapp.app import create_app as create_topology_app  # noqa: E402


def _surface_colors(run_id: str, attempt: int) -> dict:
    """Map the real validation von-Mises field to STL face stress values (MPa)."""
    import meshio
    import numpy as np
    import trimesh
    from scipy.spatial import cKDTree

    state = runs.load_state(run_id)
    a = runs.get_attempt(state, attempt)
    adir = runs.attempt_dir(run_id, a["n"])
    stl = adir / "surface" / "part.stl"
    vtu = adir / "validation" / "fields.vtu"
    if not stl.is_file() or not vtu.is_file():
        raise RunError(
            "no_validation_field",
            "stress colours need the finished surface and validation field",
            "wait for validation to finish",
        )
    mesh = trimesh.load(stl, force="mesh")
    m = meshio.read(vtu)
    cells = next(c.data for c in m.cells if c.type == "hexahedron")
    centers = np.asarray(m.points)[cells].mean(axis=1)
    values = np.asarray(m.cell_data["von_mises"][0], dtype=float).reshape(-1)
    if len(values) != len(centers):
        raise RunError("bad_field", "validation field length does not match cells")
    _, nearest = cKDTree(centers).query(np.asarray(mesh.triangles_center), k=1)
    face_values = values[nearest]
    positive = face_values[face_values > 0]
    p99 = float(np.percentile(positive, 99)) if len(positive) else float(face_values.max())
    return {
        "ok": True,
        "run_id": run_id,
        "attempt": a["n"],
        "field": "von_mises_MPa",
        "face_count": int(len(face_values)),
        "face_values": [round(float(v), 5) for v in face_values],
        "min_mpa": round(float(face_values.min()), 5),
        "max_mpa": round(float(face_values.max()), 5),
        "p99_mpa": round(p99, 5),
        "source": "Topology Agent validation fields.vtu (element-centroid von Mises mapped to surface faces)",
    }


async def status(_: Request) -> JSONResponse:
    return JSONResponse(
        {
            "ok": True,
            "engine": "topology-agent",
            "version": __version__,
            "runs_dir": str(ROOT / ".simbase-runs"),
            "features": ["3d_simp", "pyamg", "marching_cubes", "taubin", "validate", "printcheck"],
        }
    )


async def surface_colors(request: Request) -> JSONResponse:
    run_id = request.path_params["run_id"]
    try:
        attempt = int(request.path_params["attempt"])
        res = await anyio.to_thread.run_sync(_surface_colors, run_id, attempt)
    except (RunError, ValueError) as exc:
        return JSONResponse(
            {"ok": False, "error": "surface_colors_failed", "message": getattr(exc, "message", str(exc))},
            status_code=404,
        )
    return JSONResponse(res, headers={"Cache-Control": "no-store"})


def create_app(dist: Path) -> Starlette:
    if not (dist / "index.html").is_file():
        raise SystemExit(f"SimBase frontend build not found at {dist}; run `npm run build` first.")
    routes = [
        Route("/api/simbase/status", status, methods=["GET"]),
        Route("/api/simbase/surface-colors/{run_id}/{attempt}", surface_colors, methods=["GET"]),
        Mount("/ta", app=create_topology_app()),
        Mount("/", app=StaticFiles(directory=str(dist), html=True), name="simbase-static"),
    ]
    return Starlette(routes=routes)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4173)
    parser.add_argument("--dist", default=str(ROOT / "dist"))
    args = parser.parse_args()
    import uvicorn

    app = create_app(Path(args.dist).resolve())
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
