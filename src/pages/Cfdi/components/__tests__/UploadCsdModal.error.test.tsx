/**
 * hz:b0c28cec:D1 — si el SAT/Facturapi rechaza el CSD (contraseña, .cer y .key que no son pareja, e.firma en lugar del CSD…),
 * el servidor dice qué está mal y qué hacer. Ese texto se queda en la ventana, junto a los archivos, y no sólo en un aviso que
 * desaparece a los 5 segundos.
 */
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import es from '@/locales/es/cfdi.json'

const traducir = (key: string) => {
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], es as any)
  return typeof raw === 'string' ? raw : key
}
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: traducir, i18n: { language: 'es' } }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

const mutacion: { isPending: boolean; isError: boolean; error: unknown; mutate: any; mutateAsync?: any; reset: any } = {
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

/** hz:fefe1a4f:D4 · Codex r1 #3: entre el toque y la petición se leen los dos archivos; ahí se podía cerrar y la respuesta cerraba la del otro RFC. */
describe('UploadCsdModal · desde el toque no se cierra', () => {
  const llenar = () => {
    const [cer, key] = Array.from(document.querySelectorAll<HTMLInputElement>('input[type=file]'))
    fireEvent.change(cer, { target: { files: [new File(['a'], 'a.cer')] } })
    fireEvent.change(key, { target: { files: [new File(['b'], 'b.key')] } })
    fireEvent.change(document.querySelector('input[type=password]')!, { target: { value: 'x' } })
  }
  const subir = () => screen.getByRole('button', { name: es.csdDialog.submit })
  const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  afterEach(() => vi.unstubAllGlobals())

  it('mientras lee los archivos y mientras sube; al terminar la cierra la pantalla', async () => {
    let leer: () => void = () => {}
    const leidos = new Promise<void>(r => (leer = r))
    class Lector {
      result = 'data:;base64,YQ=='
      onload: (() => void) | null = null
      readAsDataURL() {
        void leidos.then(() => this.onload?.())
      }
    }
    vi.stubGlobal('FileReader', Lector)
    let contestar: (v: unknown) => void = () => {}
    mutacion.mutateAsync = vi.fn(() => new Promise(r => (contestar = r)))
    const onClose = vi.fn()
    render(<UploadCsdModal open onClose={onClose} emisor={emisor} />)
    llenar()
    fireEvent.click(subir())
    escape()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(subir())
    leer()
    await waitFor(() => expect(mutacion.mutateAsync).toHaveBeenCalledTimes(1))
    escape()
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => contestar({}))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('si no se puede leer un archivo, lo dice y se puede salir', async () => {
    class LectorRoto {
      error = new Error('no se pudo')
      onerror: (() => void) | null = null
      readAsDataURL() {
        setTimeout(() => this.onerror?.())
      }
    }
    vi.stubGlobal('FileReader', LectorRoto)
    mutacion.mutateAsync = vi.fn()
    const onClose = vi.fn()
    render(<UploadCsdModal open onClose={onClose} emisor={emisor} />)
    llenar()
    fireEvent.click(subir())
    expect(await screen.findByRole('alert')).toHaveTextContent(es.csdDialog.unreadable)
    expect(mutacion.mutateAsync).not.toHaveBeenCalled()
    escape()
    expect(onClose).toHaveBeenCalled()
  })
})
