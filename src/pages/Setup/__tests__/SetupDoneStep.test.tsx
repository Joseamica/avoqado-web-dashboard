import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'es' },
    t: (k: string, o?: any) => (o?.defaultValue ?? k).replace(/\{\{(\w+)\}\}/g, (_: string, n: string) => String(o?.[n] ?? '')),
  }),
}))
import { SetupDoneStep } from '../steps/SetupDoneStep'

describe('SetupDoneStep — modalidad REAL de la prueba', () => {
  it('ENDS_FREE: dice que termina sin cobro y que ese día podrá contratar el Básico (fecha en hora de México)', () => {
    // 01-dic 03:00 UTC = 30-nov en México
    render(<SetupDoneStep onFinish={() => {}} trialModality="ENDS_FREE" trialEndsAt="2026-12-01T03:00:00.000Z" />)
    expect(
      screen.getByText(/Tu prueba de Pro termina el 30 de noviembre sin cobro\. Ese día podrás contratar el Básico\./),
    ).toBeInTheDocument()
    expect(screen.getByText('Cámbialo en «Tu plan»')).toBeInTheDocument()
  })

  it('RENEWS_AS_PRO: dice que se renueva como Pro', () => {
    render(<SetupDoneStep onFinish={() => {}} trialModality="RENEWS_AS_PRO" trialEndsAt="2026-12-15T18:00:00.000Z" />)
    expect(screen.getByText('Tu prueba de Pro se renueva como Pro el 15 de diciembre.')).toBeInTheDocument()
  })

  it('RENEWS_AS_PRO con un plan Premium: dice Premium, no Pro (la prueba se renueva como el plan que se pidió)', () => {
    render(<SetupDoneStep onFinish={() => {}} planName="Premium" trialModality="RENEWS_AS_PRO" trialEndsAt="2026-12-15T18:00:00.000Z" />)
    expect(screen.getByText('Tu prueba de Premium se renueva como Premium el 15 de diciembre.')).toBeInTheDocument()
  })

  it('sin modalidad o sin fecha: la pantalla de siempre, sin renglón de prueba', () => {
    const { rerender } = render(<SetupDoneStep onFinish={() => {}} />)
    expect(screen.queryByTestId('done-trial')).not.toBeInTheDocument()
    rerender(<SetupDoneStep onFinish={() => {}} trialModality="ENDS_FREE" />)
    expect(screen.queryByTestId('done-trial')).not.toBeInTheDocument()
    expect(screen.getByText('Todo listo')).toBeInTheDocument()
  })

  it('con sinTarjeta: «Tu prueba de Pro termina el 15 de diciembre. Para seguir con Pro, pon tu tarjeta…»; sin él, los textos de hoy', () => {
    const { rerender } = render(
      <SetupDoneStep
        onFinish={() => {}}
        sinTarjeta
        planName="Pro"
        trialModality="RENEWS_AS_PRO"
        trialEndsAt="2026-12-15T18:00:00.000Z"
        tarjetaQueCobrara={null}
      />,
    )
    expect(
      screen.getByText(
        'Tu prueba de Pro termina el 15 de diciembre. Para seguir con Pro, pon tu tarjeta en «Tu plan»; si no, sigues en Gratis.',
      ),
    ).toBeInTheDocument()
    // La prueba sin tarjeta no «se renueva como Pro» sola: ese texto es de la prueba con tarjeta.
    expect(screen.queryByText(/se renueva como Pro/)).not.toBeInTheDocument()

    // Con una tarjeta que Stripe cobraría: ese día se cobra ESA tarjeta.
    rerender(
      <SetupDoneStep
        onFinish={() => {}}
        sinTarjeta
        planName="Premium"
        trialModality="RENEWS_AS_PRO"
        trialEndsAt="2026-12-15T18:00:00.000Z"
        tarjetaQueCobrara={{ brand: 'visa', last4: '4242' }}
      />,
    )
    expect(
      screen.getByText(
        'Tu prueba de Premium termina el 15 de diciembre; ese día se cobrará tu tarjeta ••••4242. Puedes quitarla en «Tu plan».',
      ),
    ).toBeInTheDocument()

    // Sin `sinTarjeta`: lo de hoy, aunque lleguen los campos nuevos.
    rerender(
      <SetupDoneStep
        onFinish={() => {}}
        trialModality="RENEWS_AS_PRO"
        trialEndsAt="2026-12-15T18:00:00.000Z"
        tarjetaQueCobrara={{ brand: 'visa', last4: '4242' }}
      />,
    )
    expect(screen.getByText('Tu prueba de Pro se renueva como Pro el 15 de diciembre.')).toBeInTheDocument()
    expect(screen.queryByText(/4242/)).not.toBeInTheDocument()
  })

  it('🔴 b2-r9 #7 (el caso de Codex): sinTarjeta con tarjetaQueCobrara ••••4242 y noHabraCobro true (cancelación programada, también tras recargar) → «… termina el 15 de diciembre; no se cobrará nada.», nunca «se cobrará tu tarjeta»', () => {
    const { rerender } = render(
      <SetupDoneStep
        onFinish={() => {}}
        sinTarjeta
        planName="Pro"
        trialModality="RENEWS_AS_PRO"
        trialEndsAt="2026-12-15T18:00:00.000Z"
        tarjetaQueCobrara={{ brand: 'visa', last4: '4242' }}
        noHabraCobro
      />,
    )
    expect(screen.getByText('Tu prueba de Pro termina el 15 de diciembre; no se cobrará nada.')).toBeInTheDocument()
    expect(screen.queryByText(/se cobrará tu tarjeta/)).not.toBeInTheDocument()

    // La misma regla con la modalidad ENDS_FREE (la cancelación que Stripe ya tiene programada), sin `noHabraCobro`.
    rerender(
      <SetupDoneStep
        onFinish={() => {}}
        sinTarjeta
        planName="Pro"
        trialModality="ENDS_FREE"
        trialEndsAt="2026-12-15T18:00:00.000Z"
        tarjetaQueCobrara={{ brand: 'visa', last4: '4242' }}
      />,
    )
    expect(screen.getByText('Tu prueba de Pro termina el 15 de diciembre; no se cobrará nada.')).toBeInTheDocument()
    expect(screen.queryByText(/se cobrará tu tarjeta/)).not.toBeInTheDocument()
    expect(screen.queryByText(/contratar el Básico/)).not.toBeInTheDocument()
  })

  it('🔴 I1: sinTarjeta sin saber qué tarjeta (tarjetaQueCobrara ausente: Stripe no dejó leerla) → el texto neutro, nunca «pon tu tarjeta» ni «se cobrará tu tarjeta»; con null, «pon tu tarjeta»', () => {
    const { rerender } = render(
      <SetupDoneStep onFinish={() => {}} sinTarjeta planName="Pro" trialModality="RENEWS_AS_PRO" trialEndsAt="2026-12-15T18:00:00.000Z" />,
    )
    expect(
      screen.getByText(
        'Tu prueba de Pro termina el 15 de diciembre. Revisa en «Tu plan» qué tarjeta se cobrará ese día; si no hay ninguna, tu negocio sigue en Gratis.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/pon tu tarjeta/)).not.toBeInTheDocument()
    expect(screen.queryByText(/se cobrará tu tarjeta/)).not.toBeInTheDocument()

    // `null` (Stripe dijo que no hay tarjeta): «pon tu tarjeta», como antes.
    rerender(
      <SetupDoneStep
        onFinish={() => {}}
        sinTarjeta
        planName="Pro"
        trialModality="RENEWS_AS_PRO"
        trialEndsAt="2026-12-15T18:00:00.000Z"
        tarjetaQueCobrara={null}
      />,
    )
    expect(screen.getByText(/pon tu tarjeta en «Tu plan»/)).toBeInTheDocument()

    // «No habrá cobro» sigue ganando aunque no se sepa la tarjeta.
    rerender(
      <SetupDoneStep
        onFinish={() => {}}
        sinTarjeta
        planName="Pro"
        trialModality="RENEWS_AS_PRO"
        trialEndsAt="2026-12-15T18:00:00.000Z"
        noHabraCobro
      />,
    )
    expect(screen.getByText('Tu prueba de Pro termina el 15 de diciembre; no se cobrará nada.')).toBeInTheDocument()
  })

  it('la prueba sin tarjeta que terminó antes de cerrar el alta: dice que el negocio quedó en Gratis y deja entrar', () => {
    const entrar = vi.fn()
    render(
      <SetupDoneStep
        onFinish={entrar}
        pruebaTerminada="Tu prueba terminó sin tarjeta y tu negocio quedó en Gratis. No se te cobró nada."
      />,
    )
    expect(screen.getByText('Tu prueba terminó sin tarjeta y tu negocio quedó en Gratis. No se te cobró nada.')).toBeInTheDocument()
    screen.getByRole('button', { name: 'Entrar a Avoqado' }).click()
    expect(entrar).toHaveBeenCalledTimes(1)
  })

  // Planes libres D2-4 (Codex D2 plan r1 #4, r2 #2 y #8): la prueba sin tarjeta de un plan nuevo la dice el SERVIDOR (también tras
  // recargar), con el plan que DE VERDAD concedió y los 3 días para pagar.
  it('🔴 la prueba local de un plan nuevo: su plan, su fin y los 3 días para pagar; gana a los textos de Stripe', () => {
    render(
      <SetupDoneStep
        onFinish={() => {}}
        pruebaLocal={{ planName: 'Básico', endsAt: '2027-01-20T03:00:00.000Z' }}
        sinTarjeta
        trialEndsAt="2026-12-15T18:00:00.000Z"
      />,
    )
    expect(
      screen.getByText(
        'Tu prueba de Básico termina el 19 de enero. Después tienes 3 días para pagar; si no, tu negocio pasa a Gratis. No se te cobra nada en automático.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByTestId('done-trial')).not.toBeInTheDocument()
  })

  // Codex D2 código r1 #7 y r2 #6: si ya dejó una tarjeta para cobrar al terminar (otro aparato, «Tu plan»), no dice «no se te cobra
  // nada»; el día del cobro es el que manda el SERVIDOR (`cobraEl`, sólo si ese cobro sigue en pie).
  it('🔴 la prueba local con un cobro en pie lo dice, el mismo día que termina', () => {
    render(
      <SetupDoneStep
        onFinish={() => {}}
        pruebaLocal={{ planName: 'Básico', endsAt: '2027-01-20T03:00:00.000Z', cobraEl: '2027-01-20T03:00:00.000Z' }}
      />,
    )
    expect(
      screen.getByText(
        'Tu prueba de Básico termina el 19 de enero; ese día se cobrará la tarjeta que guardaste. Puedes quitarla en «Tu plan».',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/No se te cobra nada en automático/)).not.toBeInTheDocument()
  })

  it('🔴 con el cobro otro día, dice los dos días', () => {
    render(
      <SetupDoneStep
        onFinish={() => {}}
        pruebaLocal={{ planName: 'Básico', endsAt: '2027-01-20T03:00:00.000Z', cobraEl: '2027-01-22T18:00:00.000Z' }}
      />,
    )
    expect(
      screen.getByText(
        'Tu prueba de Básico termina el 19 de enero. El 22 de enero se cobrará la tarjeta que guardaste. Puedes quitarla en «Tu plan».',
      ),
    ).toBeInTheDocument()
  })

  it('sin un cobro en pie (null), el texto de siempre', () => {
    render(<SetupDoneStep onFinish={() => {}} pruebaLocal={{ planName: 'Básico', endsAt: '2027-01-20T03:00:00.000Z', cobraEl: null }} />)
    expect(screen.getByText(/No se te cobra nada en automático/)).toBeInTheDocument()
  })

  // Codex D2 código r3 #2: con la tarjeta que dejó y su cobro en curso, fallido o en revisión, no se dice «no se te cobra nada solo».
  it('🔴 con tarjeta guardada sin un cobro en pie: manda a «Tu plan», nunca «no se cobra»', () => {
    render(
      <SetupDoneStep
        onFinish={() => {}}
        pruebaLocal={{ planName: 'Básico', endsAt: '2027-01-20T03:00:00.000Z', cobraEl: null, conTarjeta: true }}
      />,
    )
    expect(screen.queryByText(/No se te cobra nada/)).not.toBeInTheDocument()
    expect(screen.getByText(/Revisa el cobro de tu tarjeta en «Tu plan»/)).toBeInTheDocument()
  })
})
