// src/components/billing/__tests__/CancelPlanDialog.test.tsx
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CancelPlanDialog, type CancelTarget } from '../CancelPlanDialog'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params: Record<string, unknown> = {}) =>
      Object.entries(params).reduce((text, [name, value]) => `${text}|${name}=${value}`, key),
  }),
}))

const PLAN: CancelTarget = {
  kind: 'PLAN',
  tierName: 'Pro',
  until: '27 oct 2026',
  classic: true,
  retentionOfferEligible: true,
}
const onConfirm = vi.fn()
const onOpenChange = vi.fn()
const onAcceptOffer = vi.fn()
const renderDialog = (props: Partial<Parameters<typeof CancelPlanDialog>[0]> = {}) =>
  render(<CancelPlanDialog open onOpenChange={onOpenChange} target={PLAN} onConfirm={onConfirm} onAcceptOffer={onAcceptOffer} {...props} />)
const pick = (id: string) => userEvent.click(screen.getByText(`plan.cancel.reason.options.${id}`))

beforeEach(() => {
  onConfirm.mockReset()
  onOpenChange.mockReset()
  onAcceptOffer.mockReset()
})

describe('CancelPlanDialog', () => {
  it('asks why with seven optional reasons and says until when the plan stays', () => {
    renderDialog()
    expect(screen.getByText('plan.cancel.reason.title')).toBeInTheDocument()
    expect(screen.getByText('plan.cancel.reason.subtitlePlan|tier=Pro|date=27 oct 2026')).toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(7)
  })

  // hz:nube0000:nafc2676: «sigue activo hasta el final de tu periodo pagado» era falso para quien debe ese periodo.
  it.each([
    ['en su gracia', '8 dic 2026', 'plan.cancel.reason.subtitlePlanOwes|tier=Pro|date=8 dic 2026'],
    ['ya suspendido', null, 'plan.cancel.reason.subtitlePlanOwesNoDate|tier=Pro'],
  ])('🔴 debe un cobro, %s: dice que ya no se intenta cobrar, nunca un periodo pagado', (_caso, until, esperado) => {
    renderDialog({ target: { ...PLAN, until, owes: true, retentionOfferEligible: false } })
    expect(screen.getByText(esperado)).toBeInTheDocument()
  })

  it('can cancel without choosing a reason', async () => {
    renderDialog()
    await userEvent.click(screen.getByRole('button', { name: 'plan.cancel.confirm.cancelCta' }))
    expect(onConfirm).toHaveBeenCalledWith({})
  })

  it('sends the server reason and the trimmed comment, capped at 500 characters', async () => {
    renderDialog()
    await pick('temporary')
    fireEvent.change(screen.getByRole('textbox'), { target: { value: `  ${'x'.repeat(600)}  ` } })
    await userEvent.click(screen.getByRole('button', { name: 'plan.cancel.confirm.cancelCta' }))
    const input = onConfirm.mock.calls[0][0]
    expect(input.reason).toBe('TEMPORARY')
    expect(input.comment.length).toBeLessThanOrEqual(500)
  })

  it('maps "difícil de usar" to TOO_COMPLEX', async () => {
    renderDialog()
    await pick('tooComplex')
    await userEvent.click(screen.getByRole('button', { name: 'plan.cancel.confirm.cancelCta' }))
    expect(onConfirm).toHaveBeenCalledWith({ reason: 'TOO_COMPLEX' })
  })

  it('puts "cancel" on the left and "keep my plan" on the right, focused by default, and keeping closes', async () => {
    renderDialog()
    const [left, right] = within(screen.getByRole('dialog'))
      .getAllByRole('button')
      .filter(button => button.dataset.tour?.startsWith('cancel-'))
    expect(left).toHaveAttribute('data-tour', 'cancel-confirm')
    expect(right).toHaveAttribute('data-tour', 'cancel-keep')
    // Long labels (fr contract, «Me quedo con mi plan» at 390 px) must wrap inside their equal cells.
    expect(left).toHaveClass('whitespace-normal', 'h-auto', 'min-h-9')
    expect(right).toHaveClass('whitespace-normal', 'h-auto', 'min-h-9')
    expect(right).toHaveFocus()
    await userEvent.click(right)
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('offers the discount for "too expensive", classic plans only', async () => {
    renderDialog()
    await pick('tooExpensive')
    await userEvent.click(screen.getByRole('button', { name: 'plan.cancel.offer.acceptCta' }))
    expect(onAcceptOffer).toHaveBeenCalledTimes(1)
  })

  // Founder, 21-dic: «si no pagan el mes no se puede». Pausar regalaba el plan completo; Gratis ya hace de pausa.
  it.each([
    ['clásico', PLAN],
    ['por contrato', { ...PLAN, classic: false }],
  ])('🔴 «Cierre o pausa temporal» en un plan %s: explica Gratis y no ofrece pausar', async (_caso, target) => {
    renderDialog({ target: target as CancelTarget })
    expect(screen.queryByText('plan.cancel.temporaryNote')).toBeNull()
    await pick('temporary')
    expect(screen.getByText('plan.cancel.temporaryNote')).toBeInTheDocument()
    expect(document.querySelector('[data-tour="cancel-accept-offer"]')).toBeNull()
    await pick('tooExpensive')
    expect(screen.queryByText('plan.cancel.temporaryNote')).toBeNull()
  })

  it('«Cierre o pausa temporal» al cancelar una función suelta: sin ese texto, no pasa a Gratis', async () => {
    renderDialog({ target: { kind: 'CONTRACT', name: 'Reservas', until: null } })
    await pick('temporary')
    expect(screen.queryByText('plan.cancel.temporaryNote')).toBeNull()
  })

  it('no offer when not eligible, nor for a plan by contract', async () => {
    renderDialog({ target: { ...PLAN, retentionOfferEligible: false } as CancelTarget })
    await pick('tooExpensive')
    expect(screen.queryByRole('button', { name: 'plan.cancel.offer.acceptCta' })).toBeNull()
  })

  it('a contract says when it stops renewing and uses its own labels', () => {
    renderDialog({ target: { kind: 'CONTRACT', name: 'Reservas', until: '27 oct 2026' } })
    expect(screen.getByText('plan.cancel.reason.subtitleContract|name=Reservas|date=27 oct 2026')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'plan.cancel.reason.confirmContractCta' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'plan.cancel.reason.keepContractCta' })).toBeInTheDocument()
  })

  it('shows the Free seat rule, a note and a server error when given', () => {
    renderDialog({ seatNotice: 'CHOOSE', note: 'Revisión del pago en curso', error: 'No se pudo cancelar' })
    expect(screen.getByText('plan.seatNotice.choose')).toBeInTheDocument()
    expect(screen.getByText('Revisión del pago en curso')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo cancelar')
  })
})
