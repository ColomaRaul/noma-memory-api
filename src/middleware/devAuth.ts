import { eq } from 'drizzle-orm'
import { createMiddleware } from 'hono/factory'
import { db, schema } from '../db'
import { env } from '../env'
import type { AppEnv } from '../schemas'

let cachedUserId: string | null = null

/**
 * Auth de desarrollo (F3): todas las peticiones se atribuyen a un único usuario,
 * que se crea al vuelo si no existe.
 *
 * Existe para que los clientes nativos puedan empezar a construirse contra una
 * API real sin esperar a Sign in with Apple. Se sustituye entero en F5, pero el
 * resto del código ya lee `c.get('userId')`, así que el cambio queda contenido
 * aquí.
 */
export const devAuth = createMiddleware<AppEnv>(async (c, next) => {
  if (!cachedUserId) {
    const existing = await db.query.users.findFirst({
      where: eq(schema.users.email, env.devUserEmail),
    })
    cachedUserId =
      existing?.id ??
      (
        await db
          .insert(schema.users)
          .values({ email: env.devUserEmail })
          .returning({ id: schema.users.id })
      )[0]!.id
  }
  c.set('userId', cachedUserId)
  await next()
})
