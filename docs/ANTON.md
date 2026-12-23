# Anton-style generative design in SimBase

Reference: <https://github.com/senthurayyappan/anton>

Anton is an open-source generative-design framework built as a Blender add-on. It uses narrow-band topology optimisation (`spgrid_topo_opt` / Taichi) with implicit surfaces for result visualisation. It requires Blender, Taichi and a native/taichi build, so the Blender add-on cannot execute inside this static browser workbench.

## What SimBase uses

SimBase implements a **browser-native 2D adaptation of Anton's narrow-band idea** in `src/lib/topology.ts`:

- 2D plane-stress Q4 finite elements on a rectangular cantilever design domain.
- Left edge fixed; tip load split across the right edge at mid-height.
- Density filter with neighbourhood radius `1.5` elements; SIMP penalty `3`; optimality-criteria update with material-volume constraint.
- **Anton-style narrow band:** after initial full-domain iterations, a moving band is formed around the solid/void interface (`0.04 < ρ̃ < 0.96`) and dilated by one element. Only cells in that band update; deep solid/void cells are frozen. The reported "Anton narrow band" value is the count of moving cells.
- Thresholded density field cleaned to connected load-bearing components, extruded to depth and exported as ASCII STL.
- Surface colour maps computed from the real optimisation/analysis fields:
  - **Density** — element filtered density `ρ̃` mapped `0.4 → 1.0` through blue → cyan → teal → amber → orange.
  - **Stress** — element-centroid von Mises stress mapped `0 → max` through the same scale.
  - **Mono** — neutral material display.
- Post-optimisation structural check on the thresholded solid: Q4 solve for tip deflection, peak/99th percentile stress and effective-yield safety factor in the selected material.

## Not included / honest limits

- This is not the Blender add-on, not 3D Taichi `spgrid_topo_opt`, and not metaball/marching-cubes implicit geometry. The output is a voxel-boundary mesh.
- The material cards are SimBase's PA-CF/Al 6061-T6/Brass C360/SS 316 screening cards, not Anton's full material library.
- Anton's full pipeline includes adaptive voxel meshing, non-design regions, arbitrary imported geometry and implicit surface rendering; those remain roadmap work.
- Colours are result visualisation only; no synthetic values are introduced. Validate output with full FEA and physical tests.

## Attribution

- Anton: <https://github.com/senthurayyappan/anton> (Blender-for-Science / MIT).
- Narrow-band topology optimisation method: `spgrid_topo_opt` (Haixiang Liu, Yuanming Hu, Bo Zhu, Wojciech Matusik, Eftychios Sifakis).
