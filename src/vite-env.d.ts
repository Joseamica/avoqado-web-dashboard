/// <reference types="vite/client" />

// `scripts/textos-por-idioma.ts`
declare module 'virtual:textos/*' {
  const textos: Record<string, Record<string, unknown>>
  export default textos
}
