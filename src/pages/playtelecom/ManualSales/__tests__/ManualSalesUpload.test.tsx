/**
 * Unit tests for ManualSalesUpload.tsx — "Subir ventas fuera de TPV" upload page.
 *
 * Covers the Task 10 flow:
 *  1. Uploading a file via BulkUploadSection → parseSalesFile → previewManualSales →
 *     renders a preview table bucketed into crear ✅ / omitir ⏭️ / error ❌ with counts.
 *  2. Clicking "Crear N ventas" → applyManualSales → renders a result summary
 *     (creadas / omitidas / errores).
 *  3. The "Crear" button is disabled when there are zero rows to create.
 *  4. "Descargar template" calls downloadTemplate().
 *  5. Regression: the page renders on org routes even when the venue-scoped can()
 *     denies — it must NOT be wrapped in a venue-scoped <PermissionGate>.
 *
 * `manualSale.service` and `useCurrentOrganization` are mocked so no network calls or
 * router context are needed. `BulkUploadSection` is mocked to a minimal stand-in that
 * exposes its `onUpload` prop via a button, since its own drag/drop behavior is already
 * covered by its own tests (Stock feature).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { ManualSaleRow, BulkManualSalesResult } from '@/services/manualSale.service'

// ---------------------------------------------------------------------------
// Mock manualSale.service — no network calls
// ---------------------------------------------------------------------------
const mockParseSalesFile = vi.fn()
const mockPreviewManualSales = vi.fn()
const mockApplyManualSales = vi.fn()
const mockDownloadTemplate = vi.fn()

vi.mock('@/services/manualSale.service', () => ({
  parseSalesFile: (...args: unknown[]) => mockParseSalesFile(...args),
  previewManualSales: (...args: unknown[]) => mockPreviewManualSales(...args),
  applyManualSales: (...args: unknown[]) => mockApplyManualSales(...args),
  downloadTemplate: (...args: unknown[]) => mockDownloadTemplate(...args),
}))

// ---------------------------------------------------------------------------
// Interruptor del número de vinculación (nivel organización). `undefined` = todavía no se sabe.
// ---------------------------------------------------------------------------
let mockLinking: { enabled: boolean | undefined; isError: boolean; refetch: () => void } = {
  enabled: false,
  isError: false,
  refetch: () => {},
}
vi.mock('@/services/saleVerification.org.service', async () => ({
  // El texto de «con qué venta choca» es el real: el mismo que «Razón» en Ventas.
  numberAlertText: (
    await vi.importActual<typeof import('@/services/saleVerification.org.service')>('@/services/saleVerification.org.service')
  ).numberAlertText,
  useOrgLinkingNumberEnabled: () => mockLinking,
}))

// ---------------------------------------------------------------------------
// Mock org context — orgId comes from useCurrentOrganization (sibling pattern:
// OrgStockControlPage / OrgComisionesPage)
// ---------------------------------------------------------------------------
vi.mock('@/hooks/use-current-organization', () => ({
  useCurrentOrganization: () => ({
    organization: { name: 'PlayTelecom' },
    orgId: 'org-1',
    orgSlug: 'playtelecom',
    basePath: '/wl/organizations/playtelecom',
    venues: [],
    hasSerializedInventory: true,
    isLoading: false,
    isOwner: true,
    error: null,
  }),
}))

// ---------------------------------------------------------------------------
// Mock permissions — PermissionGate reads useAccess(); default to granted so
// the happy-path tests exercise the page content. A dedicated test overrides
// this to verify the gate actually hides content.
// ---------------------------------------------------------------------------
const mockCan = vi.fn((_perm: string) => true)
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (perm: string) => mockCan(perm), canAny: () => true, canAll: () => true }),
}))

// Mock the toast — the upload handler surfaces parse/preview failures through it
// (regression guard against the silent-failure prod bug where "Cargar" did nothing).
const mockToast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ toast: (...args: unknown[]) => mockToast(...args) }))

// ---------------------------------------------------------------------------
// Mock BulkUploadSection — a minimal stand-in exposing onUpload via a button.
// Its own drag/drop/template-button behavior is covered by the Stock feature's
// own tests; here we only need to trigger the page's onUpload callback.
// ---------------------------------------------------------------------------
vi.mock('@/pages/playtelecom/Stock/components/BulkUploadSection', () => ({
  BulkUploadSection: ({
    onUpload,
    formatHint,
    summaryLabels,
  }: {
    onUpload?: (file: File) => Promise<unknown>
    formatHint?: string
    summaryLabels?: { success?: string }
  }) => (
    <>
      <p>{formatHint}</p>
      {summaryLabels?.success && <p>{`etiqueta-carga: ${summaryLabels.success}`}</p>}
      <button
        onClick={() => {
          const file = new File(['dummy'], 'ventas.xlsx')
          void onUpload?.(file)
        }}
      >
        mock-upload-trigger
      </button>
    </>
  ),
}))

import ManualSalesUpload from '../ManualSalesUpload'

const SAMPLE_ROWS: ManualSaleRow[] = [
  {
    iccid: '8952140063000001234',
    storeName: 'BAE Pavón',
    saleDate: '2026-07-01',
    saleType: 'Línea nueva',
    paymentForm: 'Efectivo',
    amount: 200,
  },
  {
    iccid: '8952140063000001235',
    storeName: 'BAE Pavón',
    saleDate: '2026-07-01',
    saleType: 'Portabilidad',
    paymentForm: 'Tarjeta',
    amount: 250,
  },
  {
    iccid: '8952140063000001236',
    storeName: 'BAE Papagayo',
    saleDate: '2026-07-02',
    saleType: 'Línea nueva',
    paymentForm: 'No aplica',
    amount: 'No aplica',
  },
]

const PREVIEW_RESULT: BulkManualSalesResult = {
  crear: [{ index: 0, iccid: '8952140063000001234', storeName: 'BAE Pavón' }],
  omitir: [{ index: 1, iccid: '8952140063000001235', storeName: 'BAE Pavón', motivo: 'Ya existe una venta con este ICCID' }],
  error: [{ index: 2, iccid: '8952140063000001236', storeName: 'BAE Papagayo', motivo: 'Tienda no encontrada' }],
}

async function uploadSampleFile() {
  fireEvent.click(screen.getByText('mock-upload-trigger'))
  await waitFor(() => expect(mockPreviewManualSales).toHaveBeenCalled())
}

describe('ManualSalesUpload', () => {
  beforeEach(() => {
    mockParseSalesFile.mockReset()
    mockPreviewManualSales.mockReset()
    mockApplyManualSales.mockReset()
    mockDownloadTemplate.mockReset()
    mockCan.mockReset()
    mockCan.mockReturnValue(true)
    mockToast.mockReset()
    mockLinking = { enabled: false, isError: false, refetch: vi.fn() }

    mockParseSalesFile.mockResolvedValue({ rows: SAMPLE_ROWS, unknownHeaders: [] })
    mockPreviewManualSales.mockResolvedValue(PREVIEW_RESULT)
  })

  it('parses the uploaded file and previews it against the current org', async () => {
    render(<ManualSalesUpload />)

    await uploadSampleFile()

    expect(mockParseSalesFile).toHaveBeenCalledTimes(1)
    expect(mockPreviewManualSales).toHaveBeenCalledWith('org-1', SAMPLE_ROWS)
  })

  it('renders the preview table bucketed into crear / omitir / error with motivo and counts', async () => {
    render(<ManualSalesUpload />)

    await uploadSampleFile()

    // Row-level ICCIDs for all 3 buckets appear
    expect(screen.getByText('8952140063000001234')).toBeInTheDocument()
    expect(screen.getByText('8952140063000001235')).toBeInTheDocument()
    expect(screen.getByText('8952140063000001236')).toBeInTheDocument()

    // omitir/error motivo reasons render
    expect(screen.getByText('Ya existe una venta con este ICCID')).toBeInTheDocument()
    expect(screen.getByText('Tienda no encontrada')).toBeInTheDocument()

    // Counts: 1 crear, 1 omitir, 1 error
    expect(screen.getByText('1 a crear')).toBeInTheDocument()
    expect(screen.getByText('1 a omitir')).toBeInTheDocument()
    expect(screen.getByText('1 con error')).toBeInTheDocument()
    const createButton = screen.getByRole('button', { name: /Crear 1 venta/i })
    expect(createButton).toBeInTheDocument()
    expect(createButton).not.toBeDisabled()
  })

  it('disables the "Crear" button when there are zero rows to create', async () => {
    mockPreviewManualSales.mockResolvedValue({
      crear: [],
      omitir: [{ index: 0, iccid: 'X', storeName: 'Y', motivo: 'no sirve' }],
      error: [],
    })

    render(<ManualSalesUpload />)
    await uploadSampleFile()

    const createButton = screen.getByRole('button', { name: /Crear 0 ventas/i })
    expect(createButton).toBeDisabled()
  })

  it('clicking "Crear N ventas" calls applyManualSales with the org id and rows, and renders the result summary', async () => {
    mockApplyManualSales.mockResolvedValue({
      crear: [],
      omitir: [{ index: 1, iccid: '8952140063000001235', storeName: 'BAE Pavón', motivo: 'Ya existe una venta con este ICCID' }],
      error: [{ index: 2, iccid: '8952140063000001236', storeName: 'BAE Papagayo', motivo: 'Tienda no encontrada' }],
      created: 1,
    })

    render(<ManualSalesUpload />)
    await uploadSampleFile()

    fireEvent.click(screen.getByRole('button', { name: /Crear 1 venta/i }))

    await waitFor(() => expect(mockApplyManualSales).toHaveBeenCalledWith('org-1', SAMPLE_ROWS))

    // Result summary: creadas / omitidas / errores (scoped to the result
    // card's text nodes — the preview card above still shows its own "1 con
    // error" badge simultaneously, which is expected product behavior).
    expect(await screen.findByText('1 creada')).toBeInTheDocument()
    expect(screen.getByText('1 omitida')).toBeInTheDocument()
    const errorSummaries = screen.getAllByText(/con error/i)
    expect(errorSummaries.length).toBeGreaterThanOrEqual(1)
  })

  it('"Descargar template" calls downloadTemplate()', () => {
    render(<ManualSalesUpload />)

    fireEvent.click(screen.getByRole('button', { name: /Descargar template/i }))

    expect(mockDownloadTemplate).toHaveBeenCalledTimes(1)
    expect(mockDownloadTemplate).toHaveBeenCalledWith(false)
  })

  // Regression (the bug Isaac hit): on /organizations/:orgId routes there is no
  // active venue, so useAccess().can() is disabled and returns false for everyone
  // (see use-access.ts `enabled: !!venueId`). A venue-scoped <PermissionGate> here
  // rendered null → the whole page went blank. The page must render regardless of
  // can(); access is enforced by <OwnerProtectedRoute> + the backend endpoints.
  it('still renders its content when the venue-scoped can() denies (org route has no venueId)', () => {
    mockCan.mockReturnValue(false)

    render(<ManualSalesUpload />)

    expect(screen.getByText('mock-upload-trigger')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Descargar template/i })).toBeInTheDocument()
  })

  // Regression (the second prod bug Isaac hit): the /manual-sales/preview middleware
  // 400s the ENTIRE batch when a single row is invalid (e.g. a blank "Forma de Pago"),
  // so previewManualSales rejects. handleUpload used to have no try/catch → the rejection
  // was swallowed by BulkUploadSection → no preview, no status, dead "Cargar" button.
  // It must surface the backend message via toast instead of failing silently.
  it('surfaces a toast error when the preview request rejects (does not fail silently)', async () => {
    mockPreviewManualSales.mockRejectedValue({ response: { data: { message: 'La forma de pago es requerida' } } })

    render(<ManualSalesUpload />)
    fireEvent.click(screen.getByText('mock-upload-trigger'))

    await waitFor(() => expect(mockToast).toHaveBeenCalled())
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'La forma de pago es requerida', variant: 'destructive' }),
    )
  })
})

/**
 * Ventas rechazadas (Asana 1217555947497817): el operador tiene que VER cuáles
 * va a subir como rechazadas antes de confirmar — una rechazada creada por error
 * queda como venta perdida y sólo se deshace a mano.
 */
describe('ManualSalesUpload — ventas rechazadas', () => {
  beforeEach(() => {
    mockParseSalesFile.mockReset()
    mockPreviewManualSales.mockReset()
    mockApplyManualSales.mockReset()
    mockCan.mockReset()
    mockCan.mockReturnValue(true)
    mockToast.mockReset()

    mockParseSalesFile.mockResolvedValue({ rows: SAMPLE_ROWS, unknownHeaders: [] })
    mockPreviewManualSales.mockResolvedValue({
      crear: [
        { index: 0, iccid: '8952140063000001234', storeName: 'BAE Pavón', saleStatus: 'REJECTED' },
        { index: 1, iccid: '8952140063000001235', storeName: 'BAE Pavón', saleStatus: 'COMPLETED' },
      ],
      omitir: [],
      error: [],
    } as BulkManualSalesResult)
  })

  it('marca cada fila con su estatus y avisa cuántas van como rechazadas', async () => {
    render(<ManualSalesUpload />)

    await uploadSampleFile()

    expect(screen.getByText('Rechazada')).toBeInTheDocument()
    expect(screen.getByText('Aprobada')).toBeInTheDocument()
    expect(screen.getByText('1 rechazada')).toBeInTheDocument()
  })

  it('el resumen final dice cuántas de las creadas quedaron rechazadas', async () => {
    mockApplyManualSales.mockResolvedValue({
      crear: [
        { index: 0, iccid: '8952140063000001234', storeName: 'BAE Pavón', saleStatus: 'REJECTED' },
        { index: 1, iccid: '8952140063000001235', storeName: 'BAE Pavón', saleStatus: 'COMPLETED' },
      ],
      omitir: [],
      error: [],
      created: 2,
    } as BulkManualSalesResult)

    render(<ManualSalesUpload />)
    await uploadSampleFile()
    fireEvent.click(screen.getByRole('button', { name: /Crear 2 ventas/i }))

    await waitFor(() => expect(screen.getByText('2 creadas')).toBeInTheDocument())
    expect(screen.getByText('de ellas, 1 rechazada')).toBeInTheDocument()
  })

  // REGRESIÓN: sin estatus (backend viejo o archivo sin la columna) la tabla no truena.
  it('sin estatus en la respuesta la fila no muestra badge y la pantalla sigue funcionando', async () => {
    mockPreviewManualSales.mockResolvedValue({
      crear: [{ index: 0, iccid: '8952140063000001234', storeName: 'BAE Pavón' }],
      omitir: [],
      error: [],
    } as BulkManualSalesResult)

    render(<ManualSalesUpload />)
    await uploadSampleFile()

    expect(screen.getByText('8952140063000001234')).toBeInTheDocument()
    expect(screen.queryByText('Rechazada')).not.toBeInTheDocument()
    expect(screen.queryByText('1 rechazada')).not.toBeInTheDocument()
  })
})

/**
 * Incidente 2026-09-06: una columna llamada `Status` se ignoró en silencio y una
 * venta rechazada entró como buena. La pantalla ahora tiene que DECIR qué columnas
 * no leyó, antes de que el operador confirme.
 */
describe('ManualSalesUpload — columnas no leídas', () => {
  beforeEach(() => {
    mockParseSalesFile.mockReset()
    mockPreviewManualSales.mockReset()
    mockCan.mockReset()
    mockCan.mockReturnValue(true)
    mockToast.mockReset()
    mockPreviewManualSales.mockResolvedValue(PREVIEW_RESULT)
  })

  it('lista las columnas que el archivo trae y el parser no reconoció', async () => {
    mockParseSalesFile.mockResolvedValue({ rows: SAMPLE_ROWS, unknownHeaders: ['Status', 'Mes'] })

    render(<ManualSalesUpload />)
    await uploadSampleFile()

    expect(screen.getByText('Hay columnas de tu archivo que no estoy leyendo')).toBeInTheDocument()
    expect(screen.getByText('Status · Mes')).toBeInTheDocument()
  })

  it('sin columnas de sobra no muestra el aviso (no es ruido permanente)', async () => {
    mockParseSalesFile.mockResolvedValue({ rows: SAMPLE_ROWS, unknownHeaders: [] })

    render(<ManualSalesUpload />)
    await uploadSampleFile()

    expect(screen.queryByText('Hay columnas de tu archivo que no estoy leyendo')).not.toBeInTheDocument()
  })

  describe('número de vinculación', () => {
    beforeEach(() => {
      mockParseSalesFile.mockResolvedValue({ rows: SAMPLE_ROWS, unknownHeaders: [] })
    })

    const DUP_PREVIEW: BulkManualSalesResult = {
      crear: [
        { index: 0, iccid: '8952140063000001234', storeName: 'BAE Pavón', linkingDuplicate: true },
        { index: 1, iccid: '8952140063000001235', storeName: 'BAE Pavón' },
      ],
      omitir: [],
      error: [],
    }

    it('apagado: la plantilla sale sin las columnas, el texto no las menciona y no hay «Repetido»', async () => {
      mockLinking = { enabled: false, isError: false, refetch: vi.fn() }
      // El SERVIDOR con el interruptor apagado no manda `linkingDuplicate`.
      mockPreviewManualSales.mockResolvedValue({ ...DUP_PREVIEW, crear: DUP_PREVIEW.crear.map(({ linkingDuplicate: _l, ...r }) => r) })
      render(<ManualSalesUpload />)

      expect(screen.queryByText(/Número de vinculación/)).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: /Descargar template/i }))
      expect(mockDownloadTemplate).toHaveBeenCalledWith(false)

      await uploadSampleFile()
      await screen.findByText('Vista previa')
      expect(screen.queryByText('Repetido')).not.toBeInTheDocument()
    })

    it('apagado: las columnas de número no viajan en la vista previa ni al aplicar, y se avisan como no leídas', async () => {
      mockLinking = { enabled: false, isError: false, refetch: vi.fn() }
      mockParseSalesFile.mockResolvedValue({
        rows: SAMPLE_ROWS.map(r => ({ ...r, linkingNumber: '5512345678', portedNumber: '5598765432' })),
        unknownHeaders: [],
      })
      mockPreviewManualSales.mockResolvedValue(DUP_PREVIEW)
      mockApplyManualSales.mockResolvedValue({ crear: [], omitir: [], error: [] })
      render(<ManualSalesUpload />)

      await uploadSampleFile()
      const sent = mockPreviewManualSales.mock.calls[0][1] as ManualSaleRow[]
      expect(sent).toHaveLength(3)
      sent.forEach(r => {
        expect(r).not.toHaveProperty('linkingNumber')
        expect(r).not.toHaveProperty('portedNumber')
      })
      expect(await screen.findByText('Número de vinculación · Número portado')).toBeInTheDocument()

      fireEvent.click(await screen.findByRole('button', { name: /Crear/ }))
      await waitFor(() => expect(mockApplyManualSales).toHaveBeenCalled())
      ;(mockApplyManualSales.mock.calls[0][1] as ManualSaleRow[]).forEach(r => {
        expect(r).not.toHaveProperty('linkingNumber')
        expect(r).not.toHaveProperty('portedNumber')
      })
    })

    it('desconocido (la consulta falló): «Repetido» sale igual con lo que mandó el servidor', async () => {
      mockLinking = { enabled: undefined, isError: true, refetch: vi.fn() }
      mockPreviewManualSales.mockResolvedValue(DUP_PREVIEW)
      render(<ManualSalesUpload />)

      await uploadSampleFile()
      expect(await screen.findAllByText('Repetido')).toHaveLength(1)
    })

    it('prendido: la plantilla lleva las columnas, el texto las menciona y la fila repetida dice «Repetido»', async () => {
      mockLinking = { enabled: true, isError: false, refetch: vi.fn() }
      mockPreviewManualSales.mockResolvedValue(DUP_PREVIEW)
      render(<ManualSalesUpload />)

      expect(screen.getByText(/Número de vinculación/)).toBeInTheDocument()
      expect(screen.getByText(/Número portado/)).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: /Descargar template/i }))
      expect(mockDownloadTemplate).toHaveBeenCalledWith(true)

      await uploadSampleFile()
      const badges = await screen.findAllByText('Repetido')
      expect(badges).toHaveLength(1)
      expect(badges[0].closest('tr')).toHaveTextContent('8952140063000001234')
    })

    it('prendido: «Repetido» dice con qué venta choca y con qué fila del archivo (hz:0b19f986:D2)', async () => {
      mockLinking = { enabled: true, isError: false, refetch: vi.fn() }
      mockParseSalesFile.mockResolvedValue({
        rows: SAMPLE_ROWS.map(r => ({ ...r, linkingNumber: '5599990000' })),
        unknownHeaders: [],
      })
      mockPreviewManualSales.mockResolvedValue({
        crear: [
          {
            index: 0,
            iccid: '8952140063000001234',
            storeName: 'BAE Pavón',
            linkingDuplicate: true,
            linkingDuplicateOf: {
              total: 2,
              matches: [
                {
                  kind: 'SALE',
                  verificationId: 'sv-1',
                  status: 'COMPLETED',
                  date: '2026-11-30T18:00:00.000Z',
                  staffName: 'Ana López',
                  venueName: 'BAE CENTRO',
                },
              ],
            },
            linkingDuplicateRows: [2],
          },
          { index: 1, iccid: '8952140063000001235', storeName: 'BAE Pavón' },
        ],
        omitir: [],
        error: [],
      })
      render(<ManualSalesUpload />)

      await uploadSampleFile()
      const fila = (await screen.findByText('Repetido')).closest('tr')!
      // Contra la organización: quién, dónde, cuándo, en qué estado, y cuántas más.
      expect(fila).toHaveTextContent(
        /5599990000: # de vinculación repetido · choca con Ana López, BAE CENTRO, 30-nov.* \(Aprobada\) y 1 más/,
      )
      // Contra el mismo archivo: la otra fila, por el final de su SIM.
      expect(fila).toHaveTextContent('También en este archivo: SIM …001236')
      // La fila sin repetido no dice nada de esto.
      expect(screen.getByText('8952140063000001235').closest('tr')).not.toHaveTextContent('choca con')
    })

    it('servidor viejo (sólo la marca): «Repetido» sale sin detalle y no truena', async () => {
      mockLinking = { enabled: true, isError: false, refetch: vi.fn() }
      mockPreviewManualSales.mockResolvedValue(DUP_PREVIEW)
      render(<ManualSalesUpload />)

      await uploadSampleFile()
      const fila = (await screen.findByText('Repetido')).closest('tr')!
      expect(fila).not.toHaveTextContent('choca con')
      expect(fila).not.toHaveTextContent('También en este archivo')
    })

    it('prendido: el portado repetido también dice «Repetido»', async () => {
      mockLinking = { enabled: true, isError: false, refetch: vi.fn() }
      mockPreviewManualSales.mockResolvedValue({
        crear: [{ index: 0, iccid: '8952140063000001234', storeName: 'BAE Pavón', portedDuplicate: true }],
        omitir: [],
        error: [],
      })
      render(<ManualSalesUpload />)

      await uploadSampleFile()
      expect(await screen.findByText('Repetido')).toBeInTheDocument()
    })

    it.each([
      ['cargando', false],
      ['con error', true],
    ])('%s: «Descargar template» queda en gris con «Reintentar», que vuelve a consultar', (_label, isError) => {
      const refetch = vi.fn()
      mockLinking = { enabled: undefined, isError, refetch }
      render(<ManualSalesUpload />)

      const download = screen.getByRole('button', { name: /Descargar template/i })
      expect(download).toBeDisabled()
      fireEvent.click(download)
      expect(mockDownloadTemplate).not.toHaveBeenCalled()

      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
      expect(refetch).toHaveBeenCalledTimes(1)
    })
  })

  // hz:0b19f986:D6 — al crear, una fila que falla no se perdía de vista: la pantalla decía «2 con error» sin decir cuáles,
  // la tabla seguía marcando «Crear» en todas y la tarjeta de arriba decía «Exitosos: 11».
  describe('después de «Crear», cada fila dice cómo terminó', () => {
    beforeEach(() => {
      mockApplyManualSales.mockReset()
      mockLinking = { enabled: false, isError: false, refetch: vi.fn() }
      mockParseSalesFile.mockResolvedValue({ rows: SAMPLE_ROWS, unknownHeaders: [] })
    })

    const APLICADO: BulkManualSalesResult = {
      crear: [{ index: 0, iccid: '8952140063000001234', storeName: 'BAE Pavón' }],
      omitir: [{ index: 1, iccid: '8952140063000001235', storeName: 'BAE Pavón', motivo: 'ICCID ya vendido' }],
      error: [{ index: 2, iccid: '8952140063000001236', storeName: 'BAE Papagayo', motivo: 'No se pudo registrar la venta' }],
      created: 1,
    }

    it('marca Creada / Omitida / Error con su motivo, quita «Crear» y dice cómo reintentar', async () => {
      mockApplyManualSales.mockResolvedValue(APLICADO)
      render(<ManualSalesUpload />)
      await uploadSampleFile()
      fireEvent.click(screen.getByRole('button', { name: /Crear 1 venta/i }))

      expect(await screen.findByText('Resultado por fila')).toBeInTheDocument()
      expect(screen.getByText('Creada')).toBeInTheDocument()
      expect(screen.getByText('Omitida')).toBeInTheDocument()
      // «Error» y no «No se creó»: con una base lenta la venta pudo guardarse igual (Codex r1); el motivo lo dice.
      expect(screen.getByText('Error')).toBeInTheDocument()
      expect(screen.getByText('No se pudo registrar la venta')).toBeInTheDocument()
      // La tabla ya no ofrece «Crear» (volver a mandar todo el lote no es la salida).
      expect(screen.queryByText('Crear')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Crear \d+ venta/i })).not.toBeInTheDocument()
      expect(screen.getByText(/búscala en «Ventas» antes de volver a subirla/)).toBeInTheDocument()
    })

    it('sin filas fallidas no muestra el aviso de reintento', async () => {
      mockApplyManualSales.mockResolvedValue({ ...APLICADO, error: [] })
      render(<ManualSalesUpload />)
      await uploadSampleFile()
      fireEvent.click(screen.getByRole('button', { name: /Crear 1 venta/i }))

      expect(await screen.findByText('Resultado por fila')).toBeInTheDocument()
      expect(screen.queryByText(/búscala en «Ventas» antes de volver a subirla/)).not.toBeInTheDocument()
    })

    // Codex r2: «Crear» en el archivo A, «Nueva carga» con B mientras espera → la respuesta de A NO se pinta sobre las
    // filas de B (las marcaba «Creada» y escondía su «Crear» aunque B nunca se mandó).
    it('la respuesta tardía de una carga anterior no se pinta sobre el archivo nuevo', async () => {
      let terminarA: (r: BulkManualSalesResult) => void = () => {}
      mockApplyManualSales.mockImplementation(() => new Promise<BulkManualSalesResult>(res => (terminarA = res)))
      render(<ManualSalesUpload />)
      await uploadSampleFile()
      fireEvent.click(screen.getByRole('button', { name: /Crear 1 venta/i }))
      await waitFor(() => expect(mockApplyManualSales).toHaveBeenCalledTimes(1))

      const FILA_B: ManualSaleRow = { ...SAMPLE_ROWS[0], iccid: '8952140063000009999' }
      mockParseSalesFile.mockResolvedValue({ rows: [FILA_B], unknownHeaders: [] })
      mockPreviewManualSales.mockResolvedValue({
        crear: [{ index: 0, iccid: FILA_B.iccid, storeName: FILA_B.storeName }],
        omitir: [],
        error: [],
      })
      fireEvent.click(screen.getByText('mock-upload-trigger'))
      expect(await screen.findByText('8952140063000009999')).toBeInTheDocument()

      terminarA({ crear: [{ index: 0, iccid: SAMPLE_ROWS[0].iccid, storeName: 'BAE Pavón' }], omitir: [], error: [], created: 1 })

      await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Terminó la carga anterior' })))
      expect(screen.getByText('Vista previa')).toBeInTheDocument()
      expect(screen.queryByText('Resultado por fila')).not.toBeInTheDocument()
      expect(screen.queryByText('Creada')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Crear 1 venta/i })).toBeInTheDocument()
    })

    it('la tarjeta de lectura del archivo dice «Listas para crear», no «Exitosos»', () => {
      render(<ManualSalesUpload />)
      expect(screen.getByText('etiqueta-carga: Listas para crear')).toBeInTheDocument()
    })
  })
})
