# SimBase

A browser engineering workbench for **axisymmetric laminar flow**, **butane-vapour properties**, **pressure-vessel and tensile screening**, and **generative ribbed-bracket design**. Import an STL/OBJ, inspect the mesh, solve a reduced-order flow field through an axisymmetric through-bore, screen strength in printed or metal materials, and export a generative design as STL.

**Live demo:** https://sebastianmiletic.github.io/SimBase/

![SimBase flow bench](docs/screenshots/03-flow.png)

## What works

- **Import STL / OBJ** in the browser. Files stay local; nothing is uploaded. Computes envelope, volume, surface area, triangle count, and mass estimates for PA-CF, aluminium 6061-T6, brass C360 and stainless 316.
- **Laminar flow on an imported body.** Extracts a radial–axial slice through the solid, detects the internal through-channel, and solves incompressible Darcy pressure with a conjugate-gradient solver on a finite-volume grid.
  - Local permeability follows the exact **Hagen–Poiseuille** radial profile: tube `k(r)=(R²−r²)/4`, annulus `k(r)=[R_o²−r²−(R_o²−R_i²)ln(R_o/r)/ln(R_o/R_i)]/4`.
  - Outputs pressure drop, peak/mean pore speed, minimum flow area, area-based Reynolds number, CG iterations/residual, a slice heat-map and an optional 3D cutaway flow overlay.
- **Butane property model.** Vapour pressure from a Lee–Kesler/Pitzer correlation, ideal-gas vapour density, temperature-dependent liquid density and dynamic viscosity, specific heat, latent heat, lower heating value, safety-relevant saturation pressure.
- **Flame / orifice screen.** Roper circular-port laminar diffusion-flame height, burn time from 30 g, mass flow, and Re/flow regime for 0.5, 1, 2, 4, 5.2 and 8 mm orifices at the selected flow and temperature.
- **Strength bench.** Printed **PA-CF** versus Al 6061-T6, Brass C360 and SS 316:
  - thin-wall pressure-vessel screen using butane saturation pressure (gauge) → hoop, axial and von Mises stress, effective-yield safety factor;
  - tensile-coupon check from force / cross-section;
  - electrostatic/process note per material and imported-model mass.
- **Generative ribbed cantilever.** Explores 3–8 ribs, 1.2–5.4 mm rib thickness and 10–50 mm rib height; ranks feasible candidates by mass under a target safety factor; reports bending stress, second moment, tip deflection and stiffness; exports an ASCII STL.

## Screens

| Geometry | Strength | Generative |
| --- | --- | --- |
| ![Geometry](docs/screenshots/02-model.png) | ![Strength](docs/screenshots/04-strength.png) | ![Generative](docs/screenshots/05-generative.png) |

## Run locally

```sh
npm install
npm run dev        # Vite development server
npm test           # headless solver/material/generative self-test
npm run build      # production build in dist/
npm run preview    # serve dist/
```

### Launch with the `simbase` command

```sh
npm link           # once, from this folder (creates the global `simbase` command)
simbase            # rebuilds, starts localhost on :4173 (or the next free port) and opens it
```

`simbase` serves only on `127.0.0.1` / `localhost`, picks the next free port if 4173 is busy, and opens the app in your default browser. Set `SIMBASE_PORT=4180` to choose a port or `SIMBASE_NO_OPEN=1` to skip opening the browser. Stop it with `Ctrl+C`.

Sample model: `public/samples/demo-nozzle.stl` — an axisymmetric stepped nozzle with a 1.2 → 2.5 → 1.6 mm radius bore and a 48 mm length. Use **Load demo nozzle** in the app.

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
- Generative design uses a composite-section cantilever beam model (base plate + parallel ribs) — a mass/stiffness/stress screen, not topology optimisation or FEA. STL export is the generated block geometry.
- Material values are typical screening values, not design allowables. Static guidance is qualitative; validate surface resistance/continuity and ground paths.

## Roadmap

- Full 3D laminar Navier–Stokes / immersed-boundary solver and mesh adaptivity.
- Multiphase butane vaporisation / flashing and phase-distribution model.
- Co-flow shroud, preheat vaporiser, fin thermal resistance and hydrostatic fill/overfill calculators.
- FEA-style stress screening on imported geometry and topology optimisation.
- Test log/report export and shareable project files.

## Project layout

```text
src/App.tsx                 workbench UI and state
src/components/Viewer.tsx   three.js / R3F viewport
src/components/FlowField.tsx 2D slice canvas
src/lib/butane.ts           butane properties, Roper, orifice table, vessel stress
src/lib/materials.ts        printed / metal material cards
src/lib/mesh.ts             STL/OBJ import + volume/area stats
src/lib/flow.ts             axisymmetric slice extraction + CG flow solver
src/lib/generative.ts       rib search, beam screening, STL export
src/lib/selftest.ts         headless numerical smoke test
public/samples/             demo nozzle STL
```

## License

MIT © 2026 Sebastian Miletic
