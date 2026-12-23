import { useTranslation } from 'react-i18next'
import { useMemo, useState } from 'react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { TapTooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Info, Tag, Globe, BellRing } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CategoryPolicy, DerivedRow, GlobalPolicy } from '../../types/profitability'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  rows: DerivedRow[]
  /** Rows still loading / failed: «Por categoría» is derived from them */
  isLoading?: boolean
  isError?: boolean
  /** Optional: opening the drawer focused on a single product's policy */
  focusedProduct?: DerivedRow | null
}

type Tab = 'category' | 'global' | 'alerts'

const TABS: Array<{ id: Tab; labelKey: string; icon: typeof Tag; descKey: string }> = [
  { id: 'category', labelKey: 'profitability.policy.tabs.category', icon: Tag, descKey: 'profitability.policy.tabs.categoryDesc' },
  { id: 'global', labelKey: 'profitability.policy.tabs.global', icon: Globe, descKey: 'profitability.policy.tabs.globalDesc' },
  { id: 'alerts', labelKey: 'profitability.policy.tabs.alerts', icon: BellRing, descKey: 'profitability.policy.tabs.alertsDesc' },
]

export function PolicyDrawer({ open, onOpenChange, rows, isLoading, isError, focusedProduct }: Props) {
  const { t } = useTranslation('inventory')
  const [tab, setTab] = useState<Tab>(focusedProduct ? 'category' : 'category')

  // Derived from rows on every change: the drawer mounts before they load. Only typed targets are state.
  const categories = useMemo<CategoryPolicy[]>(() => {
    const map = new Map<string, { count: number; below: number }>()
    rows.forEach(r => {
      const k = r.category ?? ''
      const cur = map.get(k) ?? { count: 0, below: 0 }
      cur.count += 1
      if (r.marginPct !== null && r.marginPct < 0.5) cur.below += 1
      map.set(k, cur)
    })
    return Array.from(map.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .map(([category, v]) => ({ category, targetMarginPct: 0.5, productsBelow: v.below }))
  }, [rows])

  const [targets, setTargets] = useState<Record<string, number>>({})
  const [global, setGlobal] = useState<GlobalPolicy>({
    defaultTargetMarginPct: 0.5,
    rounding: 'PSYCHOLOGICAL_99',
    computeBy: 'MARGIN',
    costChangeAlertThresholdPct: 0.05,
  })

  const updateCategory = (category: string, targetMarginPct: number) => setTargets(prev => ({ ...prev, [category]: targetMarginPct }))

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="text-xl tracking-tight">{t('profitability.policy.title')}</SheetTitle>
          <SheetDescription>
            {focusedProduct ? t('profitability.policy.descProduct', { name: focusedProduct.name }) : t('profitability.policy.desc')}
          </SheetDescription>
        </SheetHeader>

        {/* Tab nav */}
        <div className="mt-6 border-b border-border">
          <nav className="flex items-center gap-1">
            {TABS.map(item => {
              const Icon = item.icon
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={cn(
                    'relative flex items-center gap-2 px-3 py-2.5 text-sm font-medium transition-colors',
                    active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t(item.labelKey)}
                  {active && <span className="absolute bottom-0 left-2 right-2 h-[2px] bg-primary rounded-full" />}
                </button>
              )
            })}
          </nav>
        </div>

        <p className="mt-3 text-xs text-muted-foreground">{t(TABS.find(x => x.id === tab)!.descKey)}</p>

        <div className="mt-5 space-y-5">
          {tab === 'category' && isLoading && <p className="text-sm text-muted-foreground">{t('profitability.policy.loading')}</p>}
          {tab === 'category' && !isLoading && isError && rows.length === 0 && (
            <p className="text-sm text-destructive">{t('profitability.policy.loadError')}</p>
          )}
          {tab === 'category' && !isLoading && !(isError && rows.length === 0) && (
            <ul className="space-y-2">
              {categories.map(c => {
                const tgtPct = Math.round((targets[c.category] ?? c.targetMarginPct) * 100)
                return (
                  <li key={c.category} className="rounded-xl border border-border/60 bg-card p-4 hover:border-border transition-colors">
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="font-medium text-sm truncate">{c.category || t('profitability.uncategorized')}</div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {c.productsBelow > 0 ? (
                            <>
                              <span className="text-amber-600 dark:text-amber-400 font-medium">{c.productsBelow}</span>{' '}
                              {t('profitability.policy.below')}
                            </>
                          ) : (
                            t('profitability.policy.allAbove')
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-none">
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={100}
                          value={tgtPct}
                          onChange={e => updateCategory(c.category, Math.max(0, Math.min(100, Number(e.target.value))) / 100)}
                          className="h-9 w-20 text-right tabular-nums"
                        />
                        <span className="text-sm text-muted-foreground">%</span>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}

          {tab === 'global' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-border/60 bg-card p-4">
                <div className="flex items-center justify-between gap-4 mb-1">
                  <Label className="text-sm font-medium">{t('profitability.policy.computeBy')}</Label>
                  <TooltipProvider>
                    <TapTooltip>
                      <TooltipTrigger asChild>
                        <button className="text-muted-foreground hover:text-foreground">
                          <Info className="h-3.5 w-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs text-xs leading-relaxed">
                        <p className="font-medium mb-1">{t('profitability.policy.vs')}</p>
                        <p>
                          <strong>{t('profitability.policy.margin')} 50%</strong>: {t('profitability.policy.marginHelp')}{' '}
                          <strong>Markup 50%</strong>: {t('profitability.policy.markupHelp')}
                        </p>
                      </TooltipContent>
                    </TapTooltip>
                  </TooltipProvider>
                </div>
                <RadioGroup
                  value={global.computeBy}
                  onValueChange={v => setGlobal(g => ({ ...g, computeBy: v as GlobalPolicy['computeBy'] }))}
                  className="flex gap-4 mt-3"
                >
                  <label className="flex items-center gap-2 cursor-pointer">
                    <RadioGroupItem value="MARGIN" id="compute-margin" />
                    <span className="text-sm">{t('profitability.policy.margin')}</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <RadioGroupItem value="MARKUP" id="compute-markup" />
                    <span className="text-sm">Markup</span>
                  </label>
                </RadioGroup>
              </div>

              <div className="rounded-xl border border-border/60 bg-card p-4">
                <Label className="text-sm font-medium">{t('profitability.policy.defaultTarget')}</Label>
                <p className="text-xs text-muted-foreground mt-0.5">{t('profitability.policy.defaultTargetHelp')}</p>
                <div className="flex items-center gap-2 mt-3">
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={Math.round(global.defaultTargetMarginPct * 100)}
                    onChange={e =>
                      setGlobal(g => ({
                        ...g,
                        defaultTargetMarginPct: Math.max(0, Math.min(100, Number(e.target.value))) / 100,
                      }))
                    }
                    className="h-9 w-24 text-right tabular-nums"
                  />
                  <span className="text-sm text-muted-foreground">%</span>
                </div>
              </div>

              <div className="rounded-xl border border-border/60 bg-card p-4">
                <Label className="text-sm font-medium">{t('profitability.policy.rounding')}</Label>
                <RadioGroup
                  value={global.rounding}
                  onValueChange={v => setGlobal(g => ({ ...g, rounding: v as GlobalPolicy['rounding'] }))}
                  className="mt-3 grid grid-cols-2 gap-2"
                >
                  {[
                    { v: 'NONE', l: t('profitability.policy.round.none'), ex: '$97.34' },
                    { v: 'PSYCHOLOGICAL_99', l: t('profitability.policy.round.ends99'), ex: '$97.99' },
                    { v: 'NEAREST_50', l: t('profitability.policy.round.near50'), ex: '$97.50' },
                    { v: 'WHOLE', l: t('profitability.policy.round.whole'), ex: '$97' },
                  ].map(o => (
                    <label
                      key={o.v}
                      className={cn(
                        'flex items-center justify-between gap-2 cursor-pointer rounded-lg border p-3 transition-colors',
                        global.rounding === o.v ? 'border-primary bg-primary/5' : 'border-border/60 hover:border-border',
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <RadioGroupItem value={o.v} id={`round-${o.v}`} />
                        <span className="text-sm">{o.l}</span>
                      </div>
                      <span className="text-xs tabular-nums text-muted-foreground">{o.ex}</span>
                    </label>
                  ))}
                </RadioGroup>
              </div>
            </div>
          )}

          {tab === 'alerts' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-border/60 bg-card p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <Label className="text-sm font-medium">{t('profitability.policy.costAlert')}</Label>
                    <p className="text-xs text-muted-foreground mt-0.5">{t('profitability.policy.costAlertHelp')}</p>
                  </div>
                  <Switch defaultChecked />
                </div>
                <div className="flex items-center gap-2 mt-4">
                  <span className="text-xs text-muted-foreground">{t('profitability.policy.threshold')}</span>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={Math.round(global.costChangeAlertThresholdPct * 100)}
                    onChange={e =>
                      setGlobal(g => ({
                        ...g,
                        costChangeAlertThresholdPct: Math.max(0, Math.min(100, Number(e.target.value))) / 100,
                      }))
                    }
                    className="h-8 w-20 text-right tabular-nums"
                  />
                  <span className="text-xs text-muted-foreground">{t('profitability.policy.pctChange')}</span>
                </div>
              </div>

              <div className="rounded-xl border border-border/60 bg-card p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <Label className="text-sm font-medium">{t('profitability.policy.noPolicy')}</Label>
                    <p className="text-xs text-muted-foreground mt-0.5">{t('profitability.policy.noPolicyHelp')}</p>
                  </div>
                  <Switch defaultChecked />
                </div>
              </div>

              <div className="rounded-xl border border-border/60 bg-card p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <Label className="text-sm font-medium">{t('profitability.policy.belowAlert')}</Label>
                    <p className="text-xs text-muted-foreground mt-0.5">{t('profitability.policy.belowAlertHelp')}</p>
                  </div>
                  <Switch defaultChecked />
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="mt-6 pt-4 border-t border-border space-y-3">
          <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <Info className="h-3.5 w-3.5 mt-0.5 flex-none" />
            <span>
              <strong>{t('profitability.policy.soon')}</strong> {t('profitability.policy.soonBody')}
            </span>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t('profitability.policy.close')}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
