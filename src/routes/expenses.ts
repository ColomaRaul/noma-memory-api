import { createRoute, z } from '@hono/zod-openapi'
import { type SQL, and, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm'
import { db, schema } from '../db'
import { createRouter, jsonRes as json } from '../router'
import {
  ErrorSchema,
  ExpenseCreateSchema,
  ExpenseListQuery,
  ExpenseSchema,
  ExpenseSummaryQuery,
  ExpenseSummarySchema,
  ExpenseUpdateSchema,
  IdParam,
} from '../schemas'
import { serializeExpense, toDate } from '../serialize'

const app = createRouter()
const { expenses, items, spaces } = schema

const notFound = json(ErrorSchema, 'Gasto no encontrado')

/** Filtros comunes a listado y resumen. */
const filters = (
  userId: string,
  q: { from?: string; to?: string; category?: string; spaceId?: string },
) =>
  and(
    eq(expenses.userId, userId),
    isNull(expenses.deletedAt),
    q.from ? gte(expenses.occurredAt, new Date(q.from)) : undefined,
    q.to ? lte(expenses.occurredAt, new Date(q.to)) : undefined,
    q.category ? eq(expenses.category, q.category) : undefined,
    q.spaceId ? eq(expenses.spaceId, q.spaceId) : undefined,
  )

// El resumen se registra antes que `/expenses/{id}` para que "summary" no se
// interprete como un identificador.
app.openapi(
  createRoute({
    method: 'get',
    path: '/expenses/summary',
    tags: ['expenses'],
    summary: 'Totales agregados por mes, categoría o espacio',
    request: { query: ExpenseSummaryQuery },
    responses: {
      200: json(ExpenseSummarySchema, 'Resumen'),
      400: json(ErrorSchema, 'Zona horaria no válida'),
    },
  }),
  async (c) => {
    const q = c.req.valid('query')

    // El mes de un gasto depende de la zona horaria: comprar a las 00:30 del 1
    // de marzo en Madrid es febrero en UTC. Se agrupa en hora local.
    try {
      new Intl.DateTimeFormat('en', { timeZone: q.tz })
    } catch {
      return c.json({ error: 'invalid_timezone', detail: q.tz }, 400)
    }

    const key: SQL<string> =
      q.groupBy === 'month'
        ? sql<string>`to_char(${expenses.occurredAt} at time zone ${q.tz}, 'YYYY-MM')`
        : q.groupBy === 'category'
          ? sql<string>`coalesce(${expenses.category}, '(sin categoría)')`
          : sql<string>`coalesce(${expenses.spaceId}::text, '(sin espacio)')`

    const where = filters(c.get('userId'), q)
    const count = sql<number>`count(*)::int`

    // La clave se calcula en una subconsulta y se agrupa por la columna
    // resultante. Repetir la expresión en SELECT y en GROUP BY haría que el
    // parámetro de zona horaria se enviase dos veces, y Postgres trata `$1` y
    // `$3` como expresiones distintas aunque valgan lo mismo.
    const base = db
      .select({ key: key.as('key'), currency: expenses.currency, amountCents: expenses.amountCents })
      .from(expenses)
      .where(where)
      .as('e')

    const [groups, totals] = await Promise.all([
      db
        .select({
          key: base.key,
          currency: base.currency,
          totalCents: sql<number>`sum(${base.amountCents})::int`,
          count,
        })
        .from(base)
        .groupBy(base.key, base.currency)
        .orderBy(base.key),
      db
        .select({
          currency: expenses.currency,
          totalCents: sql<number>`sum(${expenses.amountCents})::int`,
          count,
        })
        .from(expenses)
        .where(where)
        .groupBy(expenses.currency),
    ])

    return c.json({ groupBy: q.groupBy, totals, groups }, 200)
  },
)

app.openapi(
  createRoute({
    method: 'get',
    path: '/expenses',
    tags: ['expenses'],
    summary: 'Lista gastos, del más reciente al más antiguo',
    request: { query: ExpenseListQuery },
    responses: { 200: json(z.array(ExpenseSchema), 'Gastos') },
  }),
  async (c) => {
    const rows = await db
      .select()
      .from(expenses)
      .where(filters(c.get('userId'), c.req.valid('query')))
      .orderBy(desc(expenses.occurredAt))
    return c.json(rows.map(serializeExpense), 200)
  },
)

app.openapi(
  createRoute({
    method: 'post',
    path: '/expenses',
    tags: ['expenses'],
    summary: 'Registra un gasto',
    request: { body: { content: { 'application/json': { schema: ExpenseCreateSchema } } } },
    responses: {
      201: json(ExpenseSchema, 'Gasto registrado'),
      404: json(ErrorSchema, 'El item o el espacio referenciado no existe'),
    },
  }),
  async (c) => {
    const b = c.req.valid('json')
    const userId = c.get('userId')

    if (b.spaceId) {
      const space = await db.query.spaces.findFirst({
        where: and(eq(spaces.id, b.spaceId), eq(spaces.userId, userId), isNull(spaces.deletedAt)),
      })
      if (!space) return c.json({ error: 'space_not_found' }, 404)
    }
    if (b.itemId) {
      const item = await db.query.items.findFirst({
        where: and(eq(items.id, b.itemId), eq(items.userId, userId), isNull(items.deletedAt)),
      })
      if (!item) return c.json({ error: 'item_not_found' }, 404)
    }

    const [row] = await db
      .insert(expenses)
      .values({
        userId,
        amountCents: b.amountCents,
        currency: b.currency.toUpperCase(),
        category: b.category ?? null,
        merchant: b.merchant ?? null,
        occurredAt: b.occurredAt ? new Date(b.occurredAt) : new Date(),
        notes: b.notes ?? null,
        itemId: b.itemId ?? null,
        spaceId: b.spaceId ?? null,
      })
      .returning()
    return c.json(serializeExpense(row!), 201)
  },
)

app.openapi(
  createRoute({
    method: 'get',
    path: '/expenses/{id}',
    tags: ['expenses'],
    summary: 'Obtiene un gasto',
    request: { params: IdParam },
    responses: { 200: json(ExpenseSchema, 'Gasto'), 404: notFound },
  }),
  async (c) => {
    const row = await db.query.expenses.findFirst({
      where: and(
        eq(expenses.id, c.req.valid('param').id),
        eq(expenses.userId, c.get('userId')),
        isNull(expenses.deletedAt),
      ),
    })
    if (!row) return c.json({ error: 'not_found' }, 404)
    return c.json(serializeExpense(row), 200)
  },
)

app.openapi(
  createRoute({
    method: 'patch',
    path: '/expenses/{id}',
    tags: ['expenses'],
    summary: 'Actualiza un gasto',
    request: {
      params: IdParam,
      body: { content: { 'application/json': { schema: ExpenseUpdateSchema } } },
    },
    responses: { 200: json(ExpenseSchema, 'Gasto actualizado'), 404: notFound },
  }),
  async (c) => {
    const b = c.req.valid('json')
    const [row] = await db
      .update(expenses)
      .set({
        ...(b.amountCents !== undefined && { amountCents: b.amountCents }),
        ...(b.currency !== undefined && { currency: b.currency.toUpperCase() }),
        ...(b.category !== undefined && { category: b.category ?? null }),
        ...(b.merchant !== undefined && { merchant: b.merchant ?? null }),
        ...(b.occurredAt !== undefined &&
          b.occurredAt !== null && { occurredAt: toDate(b.occurredAt)! }),
        ...(b.notes !== undefined && { notes: b.notes ?? null }),
        ...(b.itemId !== undefined && { itemId: b.itemId ?? null }),
        ...(b.spaceId !== undefined && { spaceId: b.spaceId ?? null }),
      })
      .where(
        and(
          eq(expenses.id, c.req.valid('param').id),
          eq(expenses.userId, c.get('userId')),
          isNull(expenses.deletedAt),
        ),
      )
      .returning()
    if (!row) return c.json({ error: 'not_found' }, 404)
    return c.json(serializeExpense(row), 200)
  },
)

app.openapi(
  createRoute({
    method: 'delete',
    path: '/expenses/{id}',
    tags: ['expenses'],
    summary: 'Borra un gasto (lógico)',
    request: { params: IdParam },
    responses: { 200: json(ExpenseSchema, 'Gasto borrado'), 404: notFound },
  }),
  async (c) => {
    const [row] = await db
      .update(expenses)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(expenses.id, c.req.valid('param').id),
          eq(expenses.userId, c.get('userId')),
          isNull(expenses.deletedAt),
        ),
      )
      .returning()
    if (!row) return c.json({ error: 'not_found' }, 404)
    return c.json(serializeExpense(row), 200)
  },
)

export default app
