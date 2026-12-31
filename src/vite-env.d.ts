/// <reference types="vite/client" />

// `scripts/textos-por-idioma.ts`
declare module 'virtual:textos/*' {
  type Espacios = Record<string, Record<string, unknown>>
  const archivo: { textos: Espacios; respaldo: Espacios }
  export default archivo
}
