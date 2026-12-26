import { useTranslation } from 'react-i18next'
import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart'
import type { PanelDeNegocios } from '@/services/businessPanel.service'
import type { FormatosDelPanel } from '../formatosDelPanel'

/** «$8.5K»: redondeado a «$9K», la raya diría otra cifra. */
const enElEje = (n: number) => {
  const abs = Math.abs(n)
  const [cifra, letra] = abs >= 1_000_000 ? [abs / 1_000_000, 'M'] : abs >= 1_000 ? [abs / 1_000, 'K'] : [abs, '']
  return `${n < 0 ? '-' : ''}$${Number(cifra.toFixed(1))}${letra}`
}

/** Las barras de «Rendimiento» del Inicio (mismos colores), por hora, día o mes. `PerformanceChart` sólo sabe de días de la semana. */
export function PanelChart({
  serie,
  f,
  comparada,
  enCero,
}: {
  serie: PanelDeNegocios['series'][number]
  f: FormatosDelPanel
  /** `false`: ningún punto trae su par del periodo comparado; la gráfica no lo menciona. */
  comparada: boolean
  /** Lo que se dice si todas las barras miden cero. */
  enCero: string
}) {
  const { t } = useTranslation('businesses')

  // El día trae sus 24 horas: las de las orillas en que no pasó nada no se dibujan.
  const conAlgo = serie.points.map(p => !!p.current || !!p.compare)
  const puntos = (serie.unit === 'hour' ? serie.points.slice(conAlgo.indexOf(true), conAlgo.lastIndexOf(true) + 1) : serie.points).map(
    p => ({ ...p, cuando: f.barra(p.key, serie.unit) }),
  )
  if (!conAlgo.includes(true)) return <p className="flex h-full items-center justify-center text-sm text-muted-foreground">{enCero}</p>

  const nombres = { current: f.periodo, compare: f.comparado }
  return (
    <>
      <ChartContainer
        className="h-52 w-full"
        config={{
          current: { label: nombres.current, color: 'var(--primary)' },
          compare: { label: nombres.compare, color: 'color-mix(in oklab, var(--muted-foreground) 35%, transparent)' },
        }}
      >
        <BarChart accessibilityLayer data={puntos} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis
            dataKey="cuando"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            interval="equidistantPreserveStart"
            className="text-xs"
          />
          <YAxis tickLine={false} axisLine={false} tickFormatter={enElEje} width={50} className="text-xs" />
          <ReferenceLine y={0} stroke="var(--border)" />
          <ChartTooltip
            cursor={{ fill: 'var(--muted)', fillOpacity: 0.5 }}
            content={
              <ChartTooltipContent
                labelFormatter={(_, filas) => filas[0]?.payload?.cuando}
                formatter={(valor, lado) => (
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs text-muted-foreground">{nombres[lado as keyof typeof nombres]}</span>
                    <span className="font-semibold">{f.dinero(Number(valor), serie.currency)}</span>
                  </div>
                )}
              />
            }
          />
          <Bar dataKey="current" fill="var(--color-current)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          {comparada && (
            <Bar dataKey="compare" fill="var(--color-compare)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          )}
        </BarChart>
      </ChartContainer>
      {/* Lo mismo que las barras, para quien no las ve. */}
      <table className="sr-only">
        <caption>{t('performance.chart')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('performance.when')}</th>
            <th scope="col">{nombres.current}</th>
            {comparada && <th scope="col">{nombres.compare}</th>}
          </tr>
        </thead>
        <tbody>
          {puntos.map(p => (
            <tr key={p.key}>
              <th scope="row">{p.cuando}</th>
              <td>{f.dinero(p.current, serie.currency)}</td>
              {comparada && <td>{p.compare === null ? t('nd') : f.dinero(p.compare, serie.currency)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
