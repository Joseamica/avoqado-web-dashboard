/**
 * Lo que el editor de roles guarda: las líneas que se AGREGAN a lo de fábrica y las que se QUITAN.
 *
 * `permissions` del SERVIDOR suma a los de fábrica, así que basta mandar lo que no viene de fábrica. Antes se mandaba TODO lo
 * marcado como líneas sueltas: una línea suelta arrastra sus dependencias (`area-tickets:checkout` → `payments:create`) aunque
 * el comodín de fábrica que la cubría no lo hiciera, y al guardar revivía un permiso que el dueño había quitado.
 *
 * `denied` es lo de fábrica que se desmarcó, más las negaciones guardadas de permisos que este editor no conoce (una pestaña
 * abierta antes de que existieran): sin éstas, guardar borraría esa exclusión en silencio.
 */
export function lineasDelRolAGuardar(entrada: {
  seleccionados: Iterable<string>
  /** Lo de fábrica del rol, YA abierto como lo manda el SERVIDOR (ver `expandirComodines`). */
  deFabrica: readonly string[]
  conocidos: Iterable<string>
  negadosGuardados: readonly string[]
}): { permissions: string[]; denied: string[] } {
  const seleccionados = new Set(entrada.seleccionados)
  const deFabrica = new Set(entrada.deFabrica)
  const conocidos = new Set(entrada.conocidos)
  return {
    permissions: [...seleccionados].filter(p => !deFabrica.has(p)),
    denied: [
      ...new Set([...entrada.deFabrica.filter(p => !seleccionados.has(p)), ...entrada.negadosGuardados.filter(p => !conocidos.has(p))]),
    ],
  }
}
