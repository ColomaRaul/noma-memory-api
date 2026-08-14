import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { app, openApiConfig } from '../src/app'

/**
 * Vuelca el contrato a `openapi.json` en la raíz del repo.
 *
 * Ese fichero se commitea a propósito: es lo que consumen los otros tres repos
 * para generar sus clientes, y verlo en el diff de un PR es la forma de
 * enterarse de que un cambio rompe a iOS, Android o web.
 */
const doc = app.getOpenAPIDocument(openApiConfig)
const out = resolve(import.meta.dirname, '..', 'openapi.json')
writeFileSync(out, `${JSON.stringify(doc, null, 2)}\n`)
console.log(`Contrato escrito en ${out}`)
