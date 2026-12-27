import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// El push a develop no repite el CI que el PR ya pasó con el mismo contenido (hz:8095744c:D7). La búsqueda es la misma del
// SERVIDOR, que la prueba caso por caso en tests/unit/architecture/ciNoRepiteLoYaProbado.test.ts; aquí se cuida cuándo se usa.
const ci = readFileSync('.github/workflows/ci-cd.yml', 'utf8')
const trabajo = (nombre: string) => ci.split(new RegExp(`^  ${nombre}:\\n`, 'm'))[1].split(/^ {2}[\w-]+:\n/m)[0]
const enUnaLinea = (texto: string) => texto.replace(/\s+/g, ' ')

describe('CI: el push a develop no repite lo que ya salió en verde', () => {
  it('sólo busca en un push a develop y en su primer intento: PR, main y «Re-run» prueban todo', () => {
    expect(enUnaLinea(trabajo('repetido'))).toContain(
      " if: github.event_name == 'push' && github.ref == 'refs/heads/develop' && github.run_attempt == 1 continue-on-error: true ",
    )
    // Si este trabajo se saltara, GitHub se saltaría también el despliegue de main.
    expect(trabajo('repetido')).not.toMatch(/^ {4}if:/m)
  })

  it('las pruebas sólo se saltan con la liga a la corrida verde; si la búsqueda se cae, corren', () => {
    const pruebas = enUnaLinea(trabajo('test-and-build'))
    expect(pruebas).toContain(' needs: repetido ')
    expect(pruebas).toContain(" if: ${{ !cancelled() && needs.repetido.outputs.verde == '' && (")
  })

  // Las pruebas de un PR hacia main se comparan con main del SERVIDOR: no sirven para develop, aunque el contenido sea el mismo.
  it('sólo vale la corrida de un PR hacia develop', () => {
    expect(trabajo('test-and-build')).toContain(
      "name: dashboard-build-${{ github.base_ref && format('{0}-', github.base_ref) }}${{ github.sha }}\n",
    )
    expect(trabajo('repetido')).toContain('startswith("dashboard-build-develop-")) | ltrimstr("dashboard-build-develop-")')
  })
})
