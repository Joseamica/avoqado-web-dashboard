import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import InviteTeamMemberForm, { type InviteTeamMemberFormRef, type ModoDeAcceso } from './InviteTeamMemberForm'

interface InviteTeamMemberDialogProps {
  open: boolean
  onClose: () => void
  venueId: string
  onSuccess: () => void
  onSeatCapReached?: (mensaje: string) => void
}

/**
 * «Agregar al equipo»: título y botón principal de la forma única. Lo pintan Teams y OrganizationTeam.
 * El botón dice «Agregar al equipo» con PIN y «Mandar invitación» con correo, y se apaga mientras envía.
 */
export default function InviteTeamMemberDialog({ open, onClose, venueId, onSuccess, onSeatCapReached }: InviteTeamMemberDialogProps) {
  const { t } = useTranslation('team')
  const formRef = useRef<InviteTeamMemberFormRef>(null)
  const [enviando, setEnviando] = useState(false)
  const [valido, setValido] = useState(false)
  const [modo, setModo] = useState<ModoDeAcceso>('ninguno')

  return (
    <FullScreenModal
      open={open}
      onClose={onClose}
      title={t('invite.una.title')}
      contentClassName="bg-muted/30"
      actions={
        <Button data-tour="team-invite-submit" onClick={() => formRef.current?.submit()} disabled={!valido || enviando}>
          {enviando ? (
            <>
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent mr-2" />
              {t('invite.sending')}
            </>
          ) : modo === 'correo' ? (
            t('invite.una.submitEmail')
          ) : (
            t('invite.una.submitPin')
          )}
        </Button>
      }
    >
      <NoCerrarMientras guarda={enviando} />
      <div className="max-w-2xl mx-auto px-6 py-8">
        <InviteTeamMemberForm
          ref={formRef}
          unaSolaForma
          venueId={venueId}
          onSuccess={onSuccess}
          onSeatCapReached={onSeatCapReached}
          onLoadingChange={setEnviando}
          onValidChange={setValido}
          onModoChange={setModo}
        />
      </div>
    </FullScreenModal>
  )
}
