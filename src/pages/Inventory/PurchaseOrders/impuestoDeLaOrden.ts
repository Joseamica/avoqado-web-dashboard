/**
 * D43 (hz:77bc0e80:D43, Codex r1 #6): el SERVIDOR guarda el impuesto como TASA con 4 decimales (16.5 % = 0.165) y recalcula el
 * importe con ella al editar o duplicar. Un importe fijo se manda ya convertido a esa tasa, y el resumen muestra lo que de verdad
 * queda (antes $12.50 sobre $3,000 se guardaba como 0.42 % y la copia salía con $12.60).
 */
export const tasaDeImporteFijo = (importe: number, subtotal: number) => (subtotal > 0 ? Math.round((importe / subtotal) * 1e4) / 1e4 : 0)
export const aCentavos = (n: number) => Math.round(n * 100) / 100
