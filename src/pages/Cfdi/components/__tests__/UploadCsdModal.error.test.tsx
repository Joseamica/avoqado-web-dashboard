/**
 * hz:b0c28cec:D1 — si el SAT/Facturapi rechaza el CSD (contraseña, .cer y .key que no son pareja, e.firma en lugar del CSD…),
 * el servidor dice qué está mal y qué hacer. Ese texto se queda en la ventana, junto a los archivos, y no sólo en un aviso que
 * desaparece a los 5 segundos.
 */
import type { ReactNode } from 'react'
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query'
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
// Con `subida`, la mutación es la de verdad: lo que importa ahí es a cuál ventana le contesta.
let subida: ((v: { emisorId: string }) => Promise<unknown>) | null = null
vi.mock('@/hooks/use-cfdi', () => ({
  useUploadCsd: () => {
    const deVerdad = useMutation({ mutationFn: (v: { emisorId: string }) => subida!(v) })
    return subida ? deVerdad : mutacion
  },
}))

import { UploadCsdModal } from '../UploadCsdModal'

const emisor = { id: 'e1' } as any
const qc = new QueryClient()
const conQuery = { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> }
const abrir = () => render(<UploadCsdModal open onClose={() => {}} emisor={emisor} />, conQuery)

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
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    subida = null
  })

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
    const manda = vi.fn(() => new Promise(r => (contestar = r)))
    subida = manda
    const onClose = vi.fn()
    render(<UploadCsdModal open onClose={onClose} emisor={emisor} />, conQuery)
    llenar()
    fireEvent.click(subir())
    escape()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(subir())
    leer()
    await waitFor(() => expect(manda).toHaveBeenCalledTimes(1))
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
    const manda = vi.fn()
    subida = manda
    const onClose = vi.fn()
    render(<UploadCsdModal open onClose={onClose} emisor={emisor} />, conQuery)
    llenar()
    fireEvent.click(subir())
    expect(await screen.findByRole('alert')).toHaveTextContent(es.csdDialog.unreadable)
    expect(manda).not.toHaveBeenCalled()
    escape()
    expect(onClose).toHaveBeenCalled()
  })

  /** Codex r2: tras salir de una subida que no contesta, su respuesta cerraba la del otro RFC. */
  it('la respuesta de un RFC no cierra la del otro, y el otro se puede subir', async () => {
    const contestar: Record<string, (v: unknown) => void> = {}
    const manda = vi.fn((v: { emisorId: string }) => new Promise(r => (contestar[v.emisorId] = r)))
    subida = manda
    const onClose = vi.fn()
    const deQuien = (id: string, open: boolean) => <UploadCsdModal open={open} onClose={onClose} emisor={{ id } as any} />
    const { rerender } = render(deQuien('A', true), conQuery)
    llenar()
    fireEvent.click(subir())
    await waitFor(() => expect(manda).toHaveBeenCalledTimes(1))
    rerender(deQuien('A', false))
    rerender(deQuien('B', true))
    llenar()
    await act(async () => contestar.A({}))
    expect(onClose).not.toHaveBeenCalled()
    expect(document.querySelector('input[type=password]')).toHaveValue('x')
    fireEvent.click(subir())
    await waitFor(() => expect(manda).toHaveBeenCalledTimes(2))
    await act(async () => contestar.B({}))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it.each(['cierra la ventana', 'se va a otra página'])('si %s mientras lee los archivos, ya no se manda', async como => {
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
    const manda = vi.fn(() => Promise.resolve({}))
    subida = manda
    const { rerender, unmount } = render(<UploadCsdModal open onClose={() => {}} emisor={emisor} />, conQuery)
    llenar()
    fireEvent.click(subir())
    if (como === 'cierra la ventana') rerender(<UploadCsdModal open={false} onClose={() => {}} emisor={emisor} />)
    else unmount()
    await act(async () => leer())
    await act(async () => {})
    expect(manda).not.toHaveBeenCalled()
  })
})
