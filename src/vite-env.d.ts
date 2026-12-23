/// <reference types="vite/client" />

declare module 'occt-import-js' {
  interface OcctMesh {
    name?: string
    attributes?: { position?: { array: number[] } }
    index?: { array: number[] }
  }
  interface OcctResult {
    success: boolean
    meshes?: OcctMesh[]
    root?: { name?: string }
  }
  interface OcctApi {
    ReadStepFile: (data: Uint8Array, params: Record<string, unknown> | null) => OcctResult
    ReadIgesFile: (data: Uint8Array, params: Record<string, unknown> | null) => OcctResult
  }
  const init: (options?: { locateFile?: (file: string, prefix?: string) => string }) => Promise<OcctApi>
  export default init
}

declare module 'occt-import-js/dist/occt-import-js.wasm?url' {
  const url: string
  export default url
}
