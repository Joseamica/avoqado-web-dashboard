import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useToast } from '@/hooks/use-toast'
import { useUploadCsd } from '@/hooks/use-cfdi'
import { textoDelServidor } from '@/utils/apiError'
import type { Emisor } from '@/services/cfdi.service'

/** Read a File as base64 (without the data: URL prefix). Mirrors the repo's
 *  existing fileToBase64 pattern (see Superadmin/TpvUpdates.tsx). */
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.readAsDataURL(file)
    reader.onload = () => {
      const result = reader.result as string
      resolve(result.split(',')[1] ?? '')
    }
    reader.onerror = () => reject(reader.error)
  })
}

interface UploadCsdModalProps {
  open: boolean
  onClose: () => void
  emisor: Emisor | null
}

export function UploadCsdModal({ open, onClose, emisor }: UploadCsdModalProps) {
  const { t } = useTranslation('cfdi')
  const { toast } = useToast()
  const uploadMutation = useUploadCsd()

  const [cerFile, setCerFile] = useState<File | null>(null)
  const [keyFile, setKeyFile] = useState<File | null>(null)
  const [password, setPassword] = useState('')
  // Desde el toque: leer los dos archivos también tarda, y ahí todavía no hay petición.
  const [subiendo, setSubiendo] = useState(false)
  const [ilegible, setIlegible] = useState(false)

  const { reset } = uploadMutation
  // Cada vez que se abre es otra captura: lo que conteste la anterior ya no la toca.
  const apertura = useRef(0)
  useEffect(() => {
    if (open) {
      setSubiendo(false)
      setCerFile(null)
      setKeyFile(null)
      setPassword('')
      setIlegible(false)
      reset() // ni el rechazo de la vez anterior ni su respuesta tardía llegan a ésta
    }
    return () => void (apertura.current += 1) // también al irse a otra página
  }, [open, reset])

  const canSubmit = !subiendo && !!cerFile && !!keyFile && password.length > 0

  const handleSubmit = async () => {
    if (!emisor) return
    if (!cerFile || !keyFile) {
      toast({ title: t('csdDialog.missingFiles'), variant: 'destructive' })
      return
    }
    setSubiendo(true)
    setIlegible(false)
    const esta = apertura.current
    const archivos = await Promise.all([fileToBase64(cerFile), fileToBase64(keyFile)]).catch(() => null)
    if (esta !== apertura.current) return
    if (!archivos) {
      setSubiendo(false)
      return setIlegible(true)
    }
    const [cerBase64, keyBase64] = archivos
    // Van en este `mutate`, no en la mutación: `reset()` los descarta al abrir otra. El rechazo se enseña abajo, junto a los archivos.
    uploadMutation.mutate(
      { emisorId: emisor.id, data: { cerBase64, keyBase64, password } },
      { onSuccess: onClose, onSettled: () => setSubiendo(false) },
    )
  }

  return (
    <FullScreenModal
      open={open}
      onClose={onClose}
      title={t('csdDialog.title')}
      contentClassName="bg-muted/30"
      actions={
        <Button onClick={handleSubmit} disabled={!canSubmit}>
          {subiendo && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t('csdDialog.submit')}
        </Button>
      }
    >
      <NoCerrarMientras guarda={subiendo} />
      <div className="mx-auto max-w-2xl p-6">
        <section className="rounded-2xl border border-input bg-card p-6 space-y-5">
          <p className="text-sm text-muted-foreground">{t('csdDialog.description')}</p>

          <div className="space-y-2">
            <Label>{t('csdDialog.cerLabel')}</Label>
            <label className="flex h-12 cursor-pointer items-center gap-3 rounded-md border border-input px-3 text-sm hover:bg-muted/50">
              <input type="file" accept=".cer" className="sr-only" onChange={e => setCerFile(e.target.files?.[0] ?? null)} />
              <span className="rounded-md border border-input bg-background px-3 py-1 font-medium">{t('csdDialog.chooseFile')}</span>
              <span className="truncate text-muted-foreground">{cerFile?.name ?? t('csdDialog.noFile')}</span>
            </label>
          </div>

          <div className="space-y-2">
            <Label>{t('csdDialog.keyLabel')}</Label>
            <label className="flex h-12 cursor-pointer items-center gap-3 rounded-md border border-input px-3 text-sm hover:bg-muted/50">
              <input type="file" accept=".key" className="sr-only" onChange={e => setKeyFile(e.target.files?.[0] ?? null)} />
              <span className="rounded-md border border-input bg-background px-3 py-1 font-medium">{t('csdDialog.chooseFile')}</span>
              <span className="truncate text-muted-foreground">{keyFile?.name ?? t('csdDialog.noFile')}</span>
            </label>
          </div>

          <div className="space-y-2">
            <Label>{t('csdDialog.passwordLabel')}</Label>
            <Input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder={t('csdDialog.passwordPlaceholder')}
              className="h-12 text-base"
              autoComplete="off"
            />
          </div>

          {/* hz:b0c28cec:D1 — el servidor dice qué está mal (contraseña, pareja, e.firma…); se queda junto a los archivos. */}
          {ilegible && (
            <div role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
              {t('csdDialog.unreadable')}
            </div>
          )}
          {uploadMutation.isError && !ilegible && (
            <div role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
              <p className="font-medium">{t('toast.csdError')}</p>
              {textoDelServidor(uploadMutation.error) && <p className="mt-1">{textoDelServidor(uploadMutation.error)}</p>}
            </div>
          )}
        </section>
      </div>
    </FullScreenModal>
  )
}
