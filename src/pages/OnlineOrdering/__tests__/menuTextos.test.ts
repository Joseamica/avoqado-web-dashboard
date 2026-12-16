/**
 * hz:433063d4:D18 · «Mostrar todo el menú» ya no dice que los paquetes no se venden en la tienda: los paquetes de clases salen desde «Paquetes».
 */
import { describe, expect, it } from 'vitest'
import en from '@/locales/en/onlineOrdering.json'
import es from '@/locales/es/onlineOrdering.json'

describe('Menú en línea · «Mostrar todo el menú»', () => {
  it('el aviso de servicios (es y en) manda los paquetes de clases a «Paquetes» y no dice que no se venden', () => {
    expect(es.menu.bulk.showAllConfirmServices).toBe(
      'Se publicará todo lo que aparece en esta lista. Las clases y los paquetes dados de alta como producto no se venden aquí (los paquetes de clases se venden desde «Paquetes», si tu tienda los ofrece): revisa la lista y apaga los que lo estén.',
    )
    expect(en.menu.bulk.showAllConfirmServices).toBe(
      "Everything on this list will be published. Classes and packs set up as a product aren't sold here (class packs are sold from «Credit Packs», if your store offers them): review the list and turn off any that are.",
    )
    expect(es.menu.bulk.showAllConfirmServices).not.toMatch(/no entregan créditos/)
    expect(en.menu.bulk.showAllConfirmServices).not.toMatch(/deliver credits/)
  })
})
