/**
 * Dónde está avoqado-server y cómo leerle los permisos, también desde un worktree.
 *
 * - `AVQ_SERVER_DIR` manda si viene (otro checkout o un worktree del servidor).
 * - Si no, el hermano `../avoqado-server` de la carpeta PRINCIPAL del dashboard: desde
 *   `avoqado-web-dashboard/.worktrees/<tema>` el `..` a secas caía en `.worktrees/` y las
 *   revisiones salían en verde sin revisar nada (hz:5dce81cd:D1, 21-dic-2026).
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DASHBOARD = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export function carpetaDelServidor() {
  if (process.env.AVQ_SERVER_DIR) return resolve(process.env.AVQ_SERVER_DIR)
  let principal = DASHBOARD
  try {
    const comun = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd: DASHBOARD,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    principal = dirname(comun)
  } catch {
    // sin git: el hermano de esta carpeta, como siempre
  }
  return resolve(principal, '..', 'avoqado-server')
}

/**
 * Importa `src/lib/permissions.ts` del servidor y devuelve sus exportaciones.
 *
 * No hace falta que el servidor tenga sus librerías instaladas (la carpeta principal no las
 * tiene): se copia el archivo a una carpeta temporal y Node (>= 23, quita los tipos solo) lo
 * carga con un `@prisma/client` mínimo cuyo `StaffRole` sale del `enum StaffRole` de su schema.
 * ponytail: si permissions.ts llega a importar otro archivo del servidor u otro enum, esto truena
 * con «Cannot find module» o «does not provide an export»; entonces agregarlo aquí.
 */
export async function permisosDelServidor(servidor) {
  const origen = join(servidor, 'src/lib/permissions.ts')
  if (!existsSync(origen)) {
    console.error(`✖ No encuentro ${origen}.`)
    console.error('  Apunta AVQ_SERVER_DIR a un checkout de avoqado-server.')
    process.exit(1)
  }
  if (!process.features?.typescript) {
    console.error(`✖ Este Node (${process.version}) no carga TypeScript solo; hace falta Node 23 o más.`)
    process.exit(1)
  }
  // Los valores de verdad de StaffRole, de su schema: `Object.values(StaffRole)` también cuadra.
  const schema = join(servidor, 'prisma/schema.prisma')
  const roles = existsSync(schema) && readFileSync(schema, 'utf8').match(/^enum StaffRole \{([^}]*)\}/m)
  if (!roles) {
    console.error(`✖ No encuentro \`enum StaffRole\` en ${schema}.`)
    process.exit(1)
  }
  const staffRole = Object.fromEntries(
    roles[1]
      .split('\n')
      .map(l => l.replace(/\/\/.*/, '').trim())
      .filter(Boolean)
      .map(v => [v, v]),
  )
  const tmp = mkdtempSync(join(tmpdir(), 'permisos-del-servidor-'))
  try {
    const prisma = join(tmp, 'node_modules/@prisma/client')
    mkdirSync(prisma, { recursive: true })
    writeFileSync(join(tmp, 'package.json'), '{"type":"module"}')
    writeFileSync(join(prisma, 'package.json'), '{"name":"@prisma/client","type":"module","exports":"./index.js"}')
    writeFileSync(join(prisma, 'index.js'), `export const StaffRole = Object.freeze(${JSON.stringify(staffRole)})\n`)
    copyFileSync(origen, join(tmp, 'permissions.ts'))
    return await import(join(tmp, 'permissions.ts'))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
