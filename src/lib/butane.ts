export const R_GAS = 8.314462618
export const BUTANE_MOLAR_KG = 0.0581222
export const BUTANE_LHV_J_KG = 45.7e6
export const REFERENCE_ATM_PA = 101325

const TC_K = 425.125
const PC_BAR = 37.96
const ACENTRIC = 0.2

export interface ButaneProps {
  temperatureC: number
  vaporPressureBar: number
  vaporPressurePa: number
  rhoVaporAtm: number
  rhoVaporSat: number
  rhoLiquid: number
  rhoLiquidGcm3: number
  muVapor: number
  nuVaporAtm: number
  nuVaporSat: number
  cpVapor: number
  latentKJkg: number
  lhvMJkg: number
  kinematicNote: string
}

/** Lee–Kesler / Pitzer vapour pressure correlation for n-butane. */
export function saturationPressureBar(temperatureC: number): number {
  const T = Math.min(Math.max(temperatureC + 273.15, 150), TC_K - 1)
  const Tr = T / TC_K
  const f0 = 5.92714 - 6.09648 / Tr - 1.28862 * Math.log(Tr) + 0.169347 * Math.pow(Tr, 6)
  const f1 = 15.2518 - 15.6875 / Tr - 13.4721 * Math.log(Tr) + 0.43577 * Math.pow(Tr, 6)
  return PC_BAR * Math.exp(f0 + ACENTRIC * f1)
}

export function liquidDensityKgM3(temperatureC: number): number {
  const rhoAtBoiling = 601.1
  return Math.max(420, rhoAtBoiling - 1.1 * (temperatureC + 0.5))
}

export function butaneProps(temperatureC: number): ButaneProps {
  const T = temperatureC + 273.15
  const psatBar = saturationPressureBar(temperatureC)
  const psatPa = psatBar * 1e5
  const rhoVaporAtm = (REFERENCE_ATM_PA * BUTANE_MOLAR_KG) / (R_GAS * T)
  const rhoVaporSat = (psatPa * BUTANE_MOLAR_KG) / (R_GAS * T)
  const muVapor = 7.5e-6 * Math.pow(T / 293.15, 0.7)
  const rhoLiquid = liquidDensityKgM3(temperatureC)
  const latentKJkg = Math.max(250, 385.5 - 0.55 * (temperatureC - 20))
  return {
    temperatureC,
    vaporPressureBar: psatBar,
    vaporPressurePa: psatPa,
    rhoVaporAtm,
    rhoVaporSat,
    rhoLiquid,
    rhoLiquidGcm3: rhoLiquid / 1000,
    muVapor,
    nuVaporAtm: muVapor / rhoVaporAtm,
    nuVaporSat: muVapor / rhoVaporSat,
    cpVapor: 1700,
    latentKJkg,
    lhvMJkg: BUTANE_LHV_J_KG / 1e6,
    kinematicNote: 'Butane vapour ν at 20 °C is roughly 5× lower than air (≈15×10⁻⁶ m²/s).',
  }
}

export function liquidVolumeMl(massG: number, temperatureC = 20): number {
  return massG / butaneProps(temperatureC).rhoLiquidGcm3
}

export function burnTimeMinForMass(massG: number, qLpm: number, rhoKgM3: number): number {
  const massFlowGPerMin = rhoKgM3 * (qLpm / 1000) * 1000
  return massFlowGPerMin > 0 ? massG / massFlowGPerMin : Infinity
}

export function massFlowGMin(qLpm: number, rhoKgM3: number): number {
  return rhoKgM3 * qLpm
}

export function reynoldsPipe(qLpm: number, diameterMm: number, rho: number, mu: number): number {
  const q = (qLpm * 1e-3) / 60
  const d = diameterMm * 1e-3
  return (4 * rho * q) / (Math.PI * mu * d)
}

export function poiseuillePressurePa(qLpm: number, diameterMm: number, lengthMm: number, mu: number): number {
  const q = (qLpm * 1e-3) / 60
  const d = diameterMm * 1e-3
  const L = lengthMm * 1e-3
  return (128 * mu * L * q) / (Math.PI * Math.pow(d, 4))
}

export function velocityPipeMmS(qLpm: number, diameterMm: number): number {
  const q = (qLpm * 1e-3) / 60
  const d = diameterMm * 1e-3
  return (q / (Math.PI * d * d * 0.25)) * 1000
}

/** Roper circular-port laminar diffusion-flame estimate for butane in air. */
export function roperFlameHeightMm(qLpm: number, fuelTemperatureC = 20): number {
  const S = (4 + 2.5) / 0.21
  const Q = (qLpm * 1e-3) / 60
  const Tinf = 293.15
  const Tfuel = fuelTemperatureC + 273.15
  return 1330 * Q * (Tinf / Tfuel) / Math.log(1 + 1 / S) * 1000
}

export interface OrificeRow {
  diameterMm: number
  velocityMmS: number
  reynolds: number
  laminar: boolean
  flameHeightMm: number
  burnTimeMin: number
}

export function orificeTable(qLpm: number, massG: number, temperatureC = 20): OrificeRow[] {
  const p = butaneProps(temperatureC)
  return [0.5, 1, 2, 4, 5.2, 8].map((d) => ({
    diameterMm: d,
    velocityMmS: velocityPipeMmS(qLpm, d),
    reynolds: reynoldsPipe(qLpm, d, p.rhoVaporAtm, p.muVapor),
    laminar: reynoldsPipe(qLpm, d, p.rhoVaporAtm, p.muVapor) < 2300,
    flameHeightMm: roperFlameHeightMm(qLpm, temperatureC),
    burnTimeMin: burnTimeMinForMass(massG, qLpm, p.rhoVaporAtm),
  }))
}

export function thinWallVessel(pressurePa: number, diameterMm: number, wallMm: number) {
  const D = diameterMm * 1e-3
  const t = wallMm * 1e-3
  const hoopPa = (pressurePa * D) / (2 * t)
  const axialPa = (pressurePa * D) / (4 * t)
  const vonMisesPa = Math.sqrt(hoopPa * hoopPa - hoopPa * axialPa + axialPa * axialPa)
  return { hoopMPa: hoopPa / 1e6, axialMPa: axialPa / 1e6, vonMisesMPa: vonMisesPa / 1e6 }
}
