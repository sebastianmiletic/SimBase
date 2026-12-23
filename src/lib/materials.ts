export type MaterialFamily = 'polymer' | 'metal'

export interface Material {
  id: string
  name: string
  short: string
  family: MaterialFamily
  process: string
  densityGCm3: number
  E_GPa: number
  yieldMPa: number
  ultimateMPa: number
  knockdown: number
  thermalWmK: number
  electrostatic: string
  note: string
  swatch: string
}

export const MATERIALS: Material[] = [
  {
    id: 'pa-cf-printed',
    name: 'PA-CF · 3D printed',
    short: 'PA-CF',
    family: 'polymer',
    process: 'FDM, dry filament',
    densityGCm3: 1.3,
    E_GPa: 6.0,
    yieldMPa: 75,
    ultimateMPa: 95,
    knockdown: 0.55,
    thermalWmK: 0.6,
    electrostatic: 'Carbon network · dissipative',
    note: 'Effective strength uses a 0.55 print/layer factor. Verify with coupons in the print orientation.',
    swatch: '#2f3a42',
  },
  {
    id: 'al6061-t6',
    name: 'Aluminum 6061-T6',
    short: 'Al 6061',
    family: 'metal',
    process: 'CNC / machined',
    densityGCm3: 2.7,
    E_GPa: 68.9,
    yieldMPa: 276,
    ultimateMPa: 310,
    knockdown: 1.0,
    thermalWmK: 167,
    electrostatic: 'Conductive · bond / ground',
    note: 'Typical handbook values. Use a design allowables check before flight or pressure service.',
    swatch: '#9aa7ad',
  },
  {
    id: 'brass-c360',
    name: 'Brass C360',
    short: 'Brass',
    family: 'metal',
    process: 'CNC / turned',
    densityGCm3: 8.5,
    E_GPa: 97,
    yieldMPa: 310,
    ultimateMPa: 385,
    knockdown: 1.0,
    thermalWmK: 115,
    electrostatic: 'Conductive · bond / ground',
    note: 'Good threads and machinability. Heavier and more expensive than aluminum.',
    swatch: '#b08d57',
  },
  {
    id: 'ss316',
    name: 'Stainless 316',
    short: 'SS 316',
    family: 'metal',
    process: 'CNC / turned',
    densityGCm3: 8.0,
    E_GPa: 193,
    yieldMPa: 205,
    ultimateMPa: 515,
    knockdown: 1.0,
    thermalWmK: 16,
    electrostatic: 'Conductive · bond / ground',
    note: 'Corrosion resistant, lower conductivity / heavier. Good for a hot insert or heat break.',
    swatch: '#7f878e',
  },
]

export const MATERIAL_BY_ID = Object.fromEntries(MATERIALS.map((m) => [m.id, m])) as Record<string, Material>

export function effectiveYield(material: Material): number {
  return material.yieldMPa * material.knockdown
}

export function effectiveUltimate(material: Material): number {
  return material.ultimateMPa * material.knockdown
}
