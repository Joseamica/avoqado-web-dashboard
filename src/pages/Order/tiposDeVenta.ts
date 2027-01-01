import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { useTerminology } from '@/hooks/use-terminology'

/** Cómo se llama el tipo de una venta: igual en la lista de Pedidos, en su detalle y en su pago (hz:0dc01bdd:D2). */
export function useNombreDelTipo() {
  const { t } = useTranslation('orders')
  const { category, term } = useTerminology()

  return useCallback(
    (type?: string | null, orderNumber?: string | null): string => {
      const tipo = (type || '').toUpperCase()
      // Un pago rápido se guarda TAKEOUT, pero no es «Para llevar».
      if ((orderNumber || '').startsWith('FAST-')) return t('types.FAST', { defaultValue: 'Venta sin productos' })
      // Fuera de los giros de comida «En el local» y «Para llevar» no dicen nada: va la palabra del giro («Venta», «Cita/Orden»…).
      if (category !== 'FOOD_SERVICE' && (tipo === 'DINE_IN' || tipo === 'TAKEOUT')) return term('order')
      return tipo ? t(`types.${tipo}`, { defaultValue: tipo }) : '-'
    },
    [t, category, term],
  )
}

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
