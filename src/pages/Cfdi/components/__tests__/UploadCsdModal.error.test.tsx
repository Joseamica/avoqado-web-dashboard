/**
 * hz:b0c28cec:D1 — si el SAT/Facturapi rechaza el CSD (contraseña, .cer y .key que no son pareja, e.firma en lugar del CSD…),
 * el servidor dice qué está mal y qué hacer. Ese texto se queda en la ventana, junto a los archivos, y no sólo en un aviso que
 * desaparece a los 5 segundos.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import es from '@/locales/es/cfdi.json'

const traducir = (key: string) => {
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], es as any)
  return typeof raw === 'string' ? raw : key
}
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: traducir, i18n: { language: 'es' } }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

const mutacion: { isPending: boolean; isError: boolean; error: unknown; mutate: any; reset: any } = {
  isPending: false,
  isError: false,
  error: null,
  mutate: vi.fn(),
  reset: vi.fn(),
}
vi.mock('@/hooks/use-cfdi', () => ({ useUploadCsd: () => mutacion }))

import { UploadCsdModal } from '../UploadCsdModal'

const emisor = { id: 'e1' } as any
const abrir = () => render(<UploadCsdModal open onClose={() => {}} emisor={emisor} />)

describe('UploadCsdModal · el rechazo se queda a la vista', () => {
  beforeEach(() => {
    Object.assign(mutacion, { isPending: false, isError: false, error: null })
    mutacion.reset.mockReset()
  })

  it('sin error no enseña ningún aviso', () => {
    abrir()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('con el 400 del servidor enseña su texto en la ventana', () => {
    const texto = 'La contraseña no abre ese archivo .key. Usa la contraseña de tu CSD (sello digital), no la de tu e.firma.'
    Object.assign(mutacion, {
      isError: true,
      error: { response: { status: 400, data: { error: texto, code: 'private_key_password_incorrect' } } },
    })
    abrir()
    const aviso = screen.getByRole('alert')
    expect(aviso.textContent).toContain(es.toast.csdError)
    expect(aviso.textContent).toContain(texto)
  })

  it('sin respuesta del servidor (red) no enseña la jerga de axios, sólo el aviso en español', () => {
    Object.assign(mutacion, { isError: true, error: { message: 'Network Error' } })
    abrir()
    const aviso = screen.getByRole('alert')
    expect(aviso.textContent).toContain(es.toast.csdError)
    expect(aviso.textContent).not.toContain('Network Error')
  })

  it('al abrir la ventana se borra el rechazo de la vez anterior', () => {
    abrir()
    expect(mutacion.reset).toHaveBeenCalled()
  })
})
