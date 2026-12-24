/** `t` sobre un solo archivo de idioma: sin respaldo en inglés, para que una palabra que falte se note. */
export const leerDe = (bundle: unknown) => (ruta: string) =>
  ruta.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), bundle)
