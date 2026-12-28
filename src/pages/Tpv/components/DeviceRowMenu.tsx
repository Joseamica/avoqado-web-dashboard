import { CheckCircle2, Eye, KeyRound, Loader2, MoreHorizontal, Pencil, RotateCw, Trash2, Wrench } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAccess } from '@/hooks/use-access'
import { isTerminalOnline } from '@/lib/terminal-status'
import type { TpvListDevice } from '@/services/tpv.service'
import { TpvCommandType } from '@/types/tpv-commands'
import { canOfferActivation, canSendCommand, getDeviceActionPolicy } from '../deviceCapabilities'
import { getLiveActionBlock, LIVE_ACTION_BLOCK_TEXT } from '../deviceListPresentation'

interface DeviceRowMenuProps {
  device: TpvListDevice
  detailTo: string
  detailState?: Record<string, unknown>
  onActivate: (device: TpvListDevice) => void
  /** Su código viene en camino: el «⋯» gira y no se puede volver a tocar. */
  activating?: boolean
  onRestart: (device: TpvListDevice) => void
  onCommand: (device: TpvListDevice, command: TpvCommandType) => void
  onDelete: (device: TpvListDevice) => void
  onRename: (device: TpvListDevice) => void
}

/**
 * Menú «⋯» de cada fila. Reemplaza los íconos sueltos de llave y ↻ (founder, 8-oct): el ↻
 * no refrescaba, REINICIABA la terminal a un clic. Como en Square, lo que cambia el aparato
 * vive en un menú y reiniciar pide confirmación (la confirmación la pinta la página).
 *
 * Cada opción pide su permiso (`tpv:update`, la casilla de su comando —`tpv:command:restart`,
 * `tpv:command:maintenance`—, `tpv:delete`) + lo que el aparato dice soportar.
 */
export function DeviceRowMenu({
  device,
  detailTo,
  detailState,
  onActivate,
  activating = false,
  onRestart,
  onCommand,
  onDelete,
  onRename,
}: DeviceRowMenuProps) {
  const { t } = useTranslation('tpv')
  const { can } = useAccess()
  const navigate = useNavigate()

  const policy = getDeviceActionPolicy(device)
  const online = isTerminalOnline(device.lastHeartbeat)
  const block = getLiveActionBlock(device, online)
  // Que falte activar no impide el mantenimiento: el SERVIDOR sólo se lo niega a una `INACTIVE` (hz:4c6cc82a:D7).
  const actionBlock = block === 'pendingActivation' && device.status !== 'INACTIVE' ? null : block
  const inMaintenance = device.status === 'MAINTENANCE'

  const canActivate = canOfferActivation(device) && can('tpv:update')
  // Cada acción pide sólo su casilla, igual que su ruta en el SERVIDOR (hz:30cef9bc:D2).
  const canRestart = can('tpv:command:restart') && canSendCommand(device, TpvCommandType.RESTART)
  const canMaintenance = can('tpv:command:maintenance')
  const canEnterMaintenance = canMaintenance && !inMaintenance && canSendCommand(device, TpvCommandType.MAINTENANCE_MODE)
  const canExitMaintenance = canMaintenance && inMaintenance && canSendCommand(device, TpvCommandType.EXIT_MAINTENANCE)
  const canRename = can('tpv:update')
  const canDelete = policy.activationPending && can('tpv:delete')
  const hasDeviceActions = canActivate || canRestart || canEnterMaintenance || canExitMaintenance

  return (
    // La fila entera navega al detalle y los clics del menú (aunque vivan en un portal) suben
    // por el árbol de React hasta ella: este contenedor los frena.
    <div className="flex justify-end" onClick={e => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 cursor-pointer"
            aria-label={t('list.menu.open')}
            aria-busy={activating}
            disabled={activating}
          >
            {activating ? <Loader2 className="size-4 animate-spin" /> : <MoreHorizontal className="size-4" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem onSelect={() => navigate(detailTo, { state: detailState })}>
            <Eye className="size-4" />
            {t('list.menu.viewDetail')}
          </DropdownMenuItem>

          {canRename && (
            <DropdownMenuItem onSelect={() => onRename(device)}>
              <Pencil className="size-4" />
              {t('device.menu.rename')}
            </DropdownMenuItem>
          )}

          {hasDeviceActions && <DropdownMenuSeparator />}

          {canActivate && (
            <DropdownMenuItem onSelect={() => onActivate(device)}>
              <KeyRound className="size-4" />
              {t('list.menu.activate')}
            </DropdownMenuItem>
          )}

          {canRestart && (
            <DropdownMenuItem onSelect={() => onRestart(device)}>
              <RotateCw className="size-4" />
              {online ? t('list.menu.restart') : t('list.menu.restartQueued')}
            </DropdownMenuItem>
          )}

          {canEnterMaintenance && (
            <DropdownMenuItem disabled={!!actionBlock} onSelect={() => onCommand(device, TpvCommandType.MAINTENANCE_MODE)}>
              <Wrench className="size-4" />
              <span className="flex flex-col">
                {t('list.menu.maintenance')}
                {actionBlock && <span className="text-xs text-muted-foreground">{t(LIVE_ACTION_BLOCK_TEXT[actionBlock])}</span>}
              </span>
            </DropdownMenuItem>
          )}

          {canExitMaintenance && (
            <DropdownMenuItem onSelect={() => onCommand(device, TpvCommandType.EXIT_MAINTENANCE)}>
              <CheckCircle2 className="size-4" />
              {t('list.menu.exitMaintenance')}
            </DropdownMenuItem>
          )}

          {canDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onDelete(device)}>
                <Trash2 className="size-4" />
                {t('list.menu.delete')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
