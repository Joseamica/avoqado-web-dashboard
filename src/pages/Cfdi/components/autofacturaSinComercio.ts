import type { Emisor } from '@/services/cfdi.service'

/**
 * hz:b0c28cec:D3: lo que el formulario del RFC necesita para saber si «Que el cliente se facture solo con el QR del ticket» aplica.
 * Aplica sólo si es el ÚNICO RFC del negocio y no tiene comercios ligados (la misma regla que el SERVIDOR al leer el ticket).
 * En un alta, el RFC nuevo se suma a los que ya hay: con uno ya guardado, serán dos.
 */
export function contextoAutofacturaDelRfc(
  emisor: Pick<Emisor, 'id'> | null | undefined,
  emisores: ReadonlyArray<unknown>,
  merchantConfigs: ReadonlyArray<{ fiscalEmisorId: string }>,
): { comerciosLigados: number; variosRfc: boolean } {
  if (!emisor) return { comerciosLigados: 0, variosRfc: emisores.length > 0 }
  return {
    comerciosLigados: merchantConfigs.filter(c => c.fiscalEmisorId === emisor.id).length,
    variosRfc: emisores.length > 1,
  }
}
