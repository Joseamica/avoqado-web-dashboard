import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Mail, Pencil } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { GlassCard } from '@/components/ui/glass-card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { PermissionGate } from '@/components/PermissionGate'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import referralsService from '@/services/referrals.service'
import type { ReferralProgramConfig } from '@/types/referrals'

/**
 * El párrafo de entrada de los dos correos de referidos (hz:5f9d6fb6:D3). El código, el cupón y su vigencia los pone siempre el
 * SERVIDOR. `datos` es su lista cerrada (`referralMessages.ts`) y `siempre`, el texto que él pone si el mensaje va vacío
 * (`email.service.ts`): aquí sólo se enseña, nunca se guarda. Van en español en los dos idiomas del panel porque así sale el correo.
 */
const MENSAJES = {
  welcomeMessageTemplate: {
    clave: 'welcome',
    siempre: 'Ya eres parte de {{negocio}}. Aquí tienes tu código de referido para compartir con tus amistades y tu familia.',
    datos: ['nombre', 'negocio', 'codigo'],
  },
  tierUpMessageTemplate: {
    clave: 'tierUp',
    siempre: '{{nombre}}, refiriste a {{referidos}} personas a {{negocio}}. Aquí tu premio.',
    datos: ['nombre', 'negocio', 'nivel', 'referidos', 'premio', 'cupon', 'dias'],
  },
} as const
type Campo = keyof typeof MENSAJES
const CAMPOS = Object.keys(MENSAJES) as Campo[]

const EJEMPLO: Record<string, string> = {
  nombre: 'Ana',
  codigo: 'ANA-7',
  nivel: 'Nivel 1',
  referidos: '5',
  premio: '15%',
  cupon: 'ANA-NIVEL1',
  dias: '90',
}

const DATO = /\{\{([^{}]*)\}\}/g
/** El primer `{{dato}}` que el SERVIDOR no conoce: con él no guarda, y uno guardado de antes no lo manda. */
const desconocido = (campo: Campo, texto: string) =>
  [...texto.matchAll(DATO)].find(([, dato]) => !(MENSAJES[campo].datos as readonly string[]).includes(dato.trim()))?.[0]

function MessageEditor({ venueId, campo, inicial, onClose }: { venueId: string; campo: Campo; inicial: string; onClose: () => void }) {
  const { t } = useTranslation('referrals')
  const { toast } = useToast()
  const { venue } = useCurrentVenue()
  const queryClient = useQueryClient()
  const caja = useRef<HTMLTextAreaElement>(null)
  const { clave, siempre, datos } = MENSAJES[campo]

  const [alAbrir] = useState(inicial)
  const [texto, setTexto] = useState(inicial || siempre)
  const limpio = texto.trim()
  const nuevo = limpio === siempre ? '' : limpio
  const malo = desconocido(campo, nuevo)

  const llave = ['referrals-config', venueId]
  const enviando = useRef(false) // `isPending` llega un instante tarde para un doble clic
  const mutation = useMutation({
    // Primero lee lo que hay HOY: otra persona pudo cambiarlo, o un guardado que «falló» sí pudo llegar. Si no es lo que dice la
    // pantalla, no lo encima: sale el aviso y la persona decide.
    mutationFn: async () => {
      const hoy = await referralsService.getConfig(venueId)
      queryClient.setQueryData(llave, hoy)
      const guardado = hoy[campo] || ''
      if (guardado !== inicial && guardado !== nuevo) return false
      if (guardado !== nuevo) await referralsService.updateConfig(venueId, { [campo]: nuevo })
      return true
    },
    onSuccess: listo => {
      if (!listo) return
      toast({ title: t('basicsEditor.success') })
      queryClient.setQueryData<ReferralProgramConfig>(llave, actual => actual && { ...actual, [campo]: nuevo })
      onClose()
    },
    onSettled: () => {
      enviando.current = false
      queryClient.invalidateQueries({ queryKey: llave }) // también si falló: quizá sí se guardó
    },
  })
  const error = mutation.error as { response?: { data?: { message?: string; error?: string } } } | null

  const guardar = () => {
    if (enviando.current) return
    enviando.current = true
    mutation.mutate()
  }

  const insertar = (dato: string) => {
    const { selectionStart, selectionEnd } = caja.current!
    caja.current!.setRangeText(`{{${dato}}}`, selectionStart, selectionEnd, 'end')
    setTexto(caja.current!.value)
    caja.current!.focus()
  }

  return (
    <FullScreenModal
      open
      onClose={() => !mutation.isPending && onClose()}
      closeDisabled={mutation.isPending}
      title={t(`messages.${clave}.title`)}
      contentClassName="bg-muted/30"
      actions={
        <Button onClick={guardar} disabled={mutation.isPending || !!malo}>
          {mutation.isPending ? t('basicsEditor.saving') : t('messages.save')}
        </Button>
      }
    >
      <div className="mx-auto max-w-2xl p-4 sm:p-6 space-y-4">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error.response?.data?.message || error.response?.data?.error || t('basicsEditor.error')}
          </p>
        )}
        {inicial !== alAbrir && inicial !== nuevo && (
          <p role="status" className="text-sm rounded-xl border border-input bg-muted p-3 break-words">
            {t('messages.changed', { texto: inicial || siempre })}
          </p>
        )}
        <section className="rounded-2xl border border-input bg-card p-4 sm:p-6 space-y-3">
          <p className="text-sm text-muted-foreground">{t(`messages.${clave}.when`)}</p>
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="referralMessage">{t('messages.label')}</Label>
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto p-0"
              onClick={() => setTexto(siempre)}
              disabled={mutation.isPending || !nuevo}
            >
              {t('messages.useUsual')}
            </Button>
          </div>
          <Textarea
            id="referralMessage"
            ref={caja}
            rows={6}
            className="text-base"
            value={texto}
            onChange={e => setTexto(e.target.value)}
            disabled={mutation.isPending}
            data-tour={`referrals-message-${clave}-text`}
          />
          <p className="text-xs text-muted-foreground">{t('messages.insertHint')}</p>
          <div className="flex flex-wrap gap-2">
            {datos.map(dato => (
              <Button
                key={dato}
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => insertar(dato)}
                disabled={mutation.isPending}
              >
                {t(`messages.data.${dato}`)}
              </Button>
            ))}
          </div>
        </section>

        {malo ? (
          <p className="text-sm text-destructive">{t('messages.unknown', { dato: malo })}</p>
        ) : (
          <section className="rounded-2xl border border-input bg-card p-4 sm:p-6">
            <p className="text-xs text-muted-foreground mb-2">{t('messages.preview')}</p>
            <p className="whitespace-pre-line break-words" data-testid="referrals-message-preview">
              {(nuevo || siempre).replace(DATO, (_, dato: string) =>
                dato.trim() === 'negocio' ? (venue?.name ?? '') : EJEMPLO[dato.trim()],
              )}
            </p>
            <p className="text-xs text-muted-foreground mt-3">{t(`messages.${clave}.always`)}</p>
          </section>
        )}
      </div>
    </FullScreenModal>
  )
}

export default function ReferralMessages({ venueId, config }: { venueId: string; config: ReferralProgramConfig }) {
  const { t } = useTranslation('referrals')
  const [editando, setEditando] = useState<Campo | null>(null)

  return (
    <GlassCard className="p-5">
      <div className="flex items-start gap-3 mb-5">
        <div className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
          <Mail className="h-5 w-5" />
        </div>
        <div>
          <h3 className="font-semibold text-sm">{t('messages.title')}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">{t('messages.description')}</p>
        </div>
      </div>

      <div className="space-y-3">
        {CAMPOS.map(campo => {
          const texto = config[campo]?.trim()
          return (
            <div key={campo} className="rounded-xl border border-input bg-muted/30 p-3 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm">{t(`messages.${MENSAJES[campo].clave}.title`)}</p>
                <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2 break-words" data-testid={`referrals-message-${campo}`}>
                  {texto && !desconocido(campo, texto) ? texto : t('messages.usual')}
                </p>
              </div>
              <PermissionGate permission="referral:configure">
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0"
                  onClick={() => setEditando(campo)}
                  data-testid={`referrals-message-${campo}-edit-btn`}
                  data-tour={`referrals-message-${MENSAJES[campo].clave}-edit-btn`}
                >
                  <Pencil className="h-3.5 w-3.5 mr-1.5" />
                  {t('basicsEditor.edit')}
                </Button>
              </PermissionGate>
            </div>
          )
        })}
      </div>

      {editando && (
        <MessageEditor venueId={venueId} campo={editando} inicial={config[editando]?.trim() ?? ''} onClose={() => setEditando(null)} />
      )}
    </GlassCard>
  )
}
