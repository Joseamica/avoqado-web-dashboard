import { useTranslation } from 'react-i18next'
import { useToast } from '@/hooks/use-toast'
import { noSeSabeSiEntro } from '@/lib/sinRespuestaClara'

/** Lo que dicen igual las ventanas que guardan un producto, su receta o un ingrediente (hz:2cf27d4c:D3). */
export function useAvisosDeGuardado() {
  const { t } = useTranslation('inventory')
  const { toast } = useToast()
  return {
    /** Sin internet desde antes no sale nada: lo dice, y lo escrito sigue en la ventana. */
    sinInternet: () => {
      if (navigator.onLine) return false
      toast({ title: t('wizard.offline.title'), description: t('wizard.offline.description'), variant: 'destructive' })
      return true
    },
    /** Lo dice si no se sabe si entró. Quien llama cierra y relee: seguir ahí volvería a mandar lo mismo encima de lo que otra persona guarde. */
    noSeSabe: (error: unknown, name?: string, description = t('wizard.saveUnknown.description')) => {
      if (!noSeSabeSiEntro(error)) return false
      toast({ title: t('wizard.saveUnknown.title', { name }), description, variant: 'destructive' })
      return true
    },
  }
}
