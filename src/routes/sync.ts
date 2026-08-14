import { createRoute } from '@hono/zod-openapi'
import { and, eq, gt } from 'drizzle-orm'
import { db, schema } from '../db'
import { createRouter } from '../router'
import { SyncQuery, SyncResponseSchema } from '../schemas'
import {
  serializeExpense,
  serializeItem,
  serializeLoan,
  serializePerson,
  serializeSpace,
} from '../serialize'

const app = createRouter()

app.openapi(
  createRoute({
    method: 'get',
    path: '/sync',
    tags: ['sync'],
    summary: 'Delta de todo lo cambiado desde una marca de tiempo',
    description:
      'Devuelve **también las filas borradas** (con `deletedAt` relleno): sin ellas un cliente ' +
      'offline no tendría forma de saber que algo dejó de existir. Sin `since`, devuelve el ' +
      'estado completo, que es lo que necesita un cliente en su primer arranque.',
    request: { query: SyncQuery },
    responses: {
      200: {
        description: 'Cambios',
        content: { 'application/json': { schema: SyncResponseSchema } },
      },
    },
  }),
  async (c) => {
    const userId = c.get('userId')
    const since = c.req.valid('query').since
    const changed = <T extends { userId: any; updatedAt: any }>(t: T) =>
      since ? and(eq(t.userId, userId), gt(t.updatedAt, new Date(since))) : eq(t.userId, userId)

    // Se captura antes de leer: si algo se modifica durante estas consultas, el
    // cliente lo recogerá en el siguiente sync en lugar de perdérselo.
    const serverTime = new Date().toISOString()

    const [spaces, items, people, loans, expenses] = await Promise.all([
      db.select().from(schema.spaces).where(changed(schema.spaces)),
      db.select().from(schema.items).where(changed(schema.items)),
      db.select().from(schema.people).where(changed(schema.people)),
      db.select().from(schema.loans).where(changed(schema.loans)),
      db.select().from(schema.expenses).where(changed(schema.expenses)),
    ])

    return c.json(
      {
        serverTime,
        spaces: spaces.map(serializeSpace),
        items: items.map(serializeItem),
        people: people.map(serializePerson),
        loans: loans.map(serializeLoan),
        expenses: expenses.map(serializeExpense),
      },
      200,
    )
  },
)

export default app
