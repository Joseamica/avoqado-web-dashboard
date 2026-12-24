// hz:ce881108:D3: fuera de los giros de comida «para comer aquí» y «para llevar» se llaman igual («Cita/Orden», «Venta»), así que
// se ofrece una sola. En «Editar venta» se conserva la que la venta ya trae.
export function tiposQueSeOfrecen(tipos: string[], esDeComida: boolean, actual?: string): string[] {
  const [queda, sobra] = actual === 'TAKEOUT' ? ['TAKEOUT', 'DINE_IN'] : ['DINE_IN', 'TAKEOUT']
  return esDeComida || !tipos.includes(queda) ? tipos : tipos.filter(tipo => tipo !== sobra)
}

/** Lo que se pide al filtrar: la opción única de esos giros incluye también a la que no se ofrece. */
export function tiposQueSeFiltran(elegidos: string[], tipos: string[], esDeComida: boolean): string[] {
  if (esDeComida || !elegidos.includes('DINE_IN') || !tipos.includes('TAKEOUT') || elegidos.includes('TAKEOUT')) return elegidos
  return [...elegidos, 'TAKEOUT']
}
