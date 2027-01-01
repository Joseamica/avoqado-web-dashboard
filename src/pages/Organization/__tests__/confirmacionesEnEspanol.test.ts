// hz:7d798c6d:D13 — «Borrar de fábrica» preguntaba «¿Enviar FACTORY_RESET a…?»: sin su texto, la ventana enseña el nombre interno.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import en from '../../../locales/en/organization.json'
import es from '../../../locales/es/organization.json'

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), 'utf8')

it('cada comando del cajón que pide confirmación tiene su texto en español y en inglés', () => {
  const lista = leer('../OrganizationTerminals.tsx').match(/const confirmable: OrgTerminalCommand\[\] = \[([\s\S]*?)\]/)?.[1] ?? ''
  const cajon = leer('../components/OrgTerminalDrawer.tsx')
  const comandos = [...lista.matchAll(/'(\w+)'/g)].map(m => m[1]).filter(c => cajon.includes(`onCommand(terminal, '${c}')`))
  expect(comandos).toEqual(expect.arrayContaining(['LOCK', 'RESTART', 'FACTORY_RESET', 'SYNC_DATA']))
  for (const idioma of [es, en]) expect(comandos.filter(c => !(c in idioma.terminals.confirm))).toEqual([])
})
