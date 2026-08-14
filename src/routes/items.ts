import { createRoute, z } from '@hono/zod-openapi'
import { and, desc, eq, exists, isNull, lte, not, sql } from 'drizzle-orm'
import { db, schema } from '../db'
import { createRouter, jsonRes as json } from '../router'
import {
  ErrorSchema,
  IdParam,
  ItemCreateQuery,
  ItemCreateSchema,
  ItemListQuery,
  ItemSchema,
  ItemUpdateSchema,
  LoanCreateSchema,
  LoanSchema,
} from '../schemas'
import { serializeItem, serializeLoan, toDate } from '../serialize'

const app = createRouter()
const { items, loans, people } = schema

const notFound = json(ErrorSchema, 'Item no encontrado')

/** Subconsulta: el item tiene un préstamo abierto ahora mismo. */
const hasActiveLoan = exists(
  db
    .select({ one: sql`1` })
    .from(loans)
    .where(
      and(eq(loans.itemId, items.id), isNull(loans.returnedAt), isNull(loans.deletedAt)),
    ),
)

app.openapi(
  createRoute({
    method: 'get',
    path: '/items',
    tags: ['items'],
    summary: 'Lista items, con filtros',
    request: { query: ItemListQuery },
    responses: { 200: json(z.array(ItemSchema), 'Items') },
  }),
  async (c) => {
    const q = c.req.valid('query')
    const rows = await db
      .select()
      .from(items)
      .where(
        and(
          eq(items.userId, c.get('userId')),
          isNull(items.deletedAt),
          q.spaceId ? eq(items.spaceId, q.spaceId) : undefined,
          q.expiringBefore ? lte(items.expiresAt, new Date(q.expiringBefore)) : undefined,
          q.lent === 'true' ? hasActiveLoan : q.lent === 'false' ? not(hasActiveLoan) : undefined,
        ),
      )
      .orderBy(desc(items.updatedAt))
    return c.json(rows.map(serializeItem), 200)
  },
)

app.openapi(
  createRoute({
    method: 'post',
    path: '/items',
    tags: ['items'],
    summary: 'Crea un item, o N copias idénticas',
    description:
      'No existe campo cantidad: cada objeto físico es una fila con identidad e historial propios. ' +
      '`copies` evita que registrar cinco baquetas sean cinco formularios.',
    request: {
      query: ItemCreateQuery,
      body: { content: { 'application/json': { schema: ItemCreateSchema } } },
    },
    responses: {
      201: json(z.array(ItemSchema), 'Items creados'),
      404: json(ErrorSchema, 'El espacio no existe'),
    },
  }),
  async (c) => {
    const body = c.req.valid('json')
    const userId = c.get('userId')

    const space = await db.query.spaces.findFirst({
      where: and(
        eq(schema.spaces.id, body.spaceId),
        eq(schema.spaces.userId, userId),
        isNull(schema.spaces.deletedAt),
      ),
    })
    if (!space) return c.json({ error: 'space_not_found' }, 404)

    const value = {
      userId,
      spaceId: body.spaceId,
      name: body.name,
      category: body.category ?? null,
      notes: body.notes ?? null,
      photoUrl: body.photoUrl ?? null,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
      attributes: body.attributes ?? {},
    }
    const rows = await db
      .insert(items)
      .values(Array.from({ length: c.req.valid('query').copies }, () => value))
      .returning()
    return c.json(rows.map(serializeItem), 201)
  },
)

app.openapi(
  createRoute({
    method: 'get',
    path: '/items/{id}',
    tags: ['items'],
    summary: 'Obtiene un item',
    request: { params: IdParam },
    responses: { 200: json(ItemSchema, 'Item'), 404: notFound },
  }),
  async (c) => {
    const row = await db.query.items.findFirst({
      where: and(
        eq(items.id, c.req.valid('param').id),
        eq(items.userId, c.get('userId')),
        isNull(items.deletedAt),
      ),
    })
    if (!row) return c.json({ error: 'not_found' }, 404)
    return c.json(serializeItem(row), 200)
  },
)

app.openapi(
  createRoute({
    method: 'patch',
    path: '/items/{id}',
    tags: ['items'],
    summary: 'Actualiza un item',
    request: {
      params: IdParam,
      body: { content: { 'application/json': { schema: ItemUpdateSchema } } },
    },
    responses: { 200: json(ItemSchema, 'Item actualizado'), 404: notFound },
  }),
  async (c) => {
    const b = c.req.valid('json')
    const [row] = await db
      .update(items)
      .set({
        ...(b.spaceId !== undefined && { spaceId: b.spaceId }),
        ...(b.name !== undefined && { name: b.name }),
        ...(b.category !== undefined && { category: b.category ?? null }),
        ...(b.notes !== undefined && { notes: b.notes ?? null }),
        ...(b.photoUrl !== undefined && { photoUrl: b.photoUrl ?? null }),
        ...(b.expiresAt !== undefined && { expiresAt: toDate(b.expiresAt) ?? null }),
        ...(b.attributes !== undefined && { attributes: b.attributes }),
      })
      .where(
        and(
          eq(items.id, c.req.valid('param').id),
          eq(items.userId, c.get('userId')),
          isNull(items.deletedAt),
        ),
      )
      .returning()
    if (!row) return c.json({ error: 'not_found' }, 404)
    return c.json(serializeItem(row), 200)
  },
)

app.openapi(
  createRoute({
    method: 'delete',
    path: '/items/{id}',
    tags: ['items'],
    summary: 'Borra un item (lógico)',
    request: { params: IdParam },
    responses: { 200: json(ItemSchema, 'Item borrado'), 404: notFound },
  }),
  async (c) => {
    const [row] = await db
      .update(items)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(items.id, c.req.valid('param').id),
          eq(items.userId, c.get('userId')),
          isNull(items.deletedAt),
        ),
      )
      .returning()
    if (!row) return c.json({ error: 'not_found' }, 404)
    return c.json(serializeItem(row), 200)
  },
)

// ------------------------------------------------------------------ Préstamos

app.openapi(
  createRoute({
    method: 'post',
    path: '/items/{id}/loan',
    tags: ['loans'],
    summary: 'Presta un item a una persona',
    request: {
      params: IdParam,
      body: { content: { 'application/json': { schema: LoanCreateSchema } } },
    },
    responses: {
      201: json(LoanSchema, 'Préstamo creado'),
      404: notFound,
      409: json(ErrorSchema, 'El item ya está prestado'),
    },
  }),
  async (c) => {
    const userId = c.get('userId')
    const itemId = c.req.valid('param').id
    const body = c.req.valid('json')

    const item = await db.query.items.findFirst({
      where: and(eq(items.id, itemId), eq(items.userId, userId), isNull(items.deletedAt)),
    })
    if (!item) return c.json({ error: 'item_not_found' }, 404)

    const person = await db.query.people.findFirst({
      where: and(
        eq(people.id, body.personId),
        eq(people.userId, userId),
        isNull(people.deletedAt),
      ),
    })
    if (!person) return c.json({ error: 'person_not_found' }, 404)

    const active = await db.query.loans.findFirst({
      where: and(eq(loans.itemId, itemId), isNull(loans.returnedAt), isNull(loans.deletedAt)),
    })
    if (active) return c.json({ error: 'already_lent', detail: active.id }, 409)

    const [row] = await db
      .insert(loans)
      .values({
        userId,
        itemId,
        personId: body.personId,
        dueAt: body.dueAt ? new Date(body.dueAt) : null,
        notes: body.notes ?? null,
      })
      .returning()
    return c.json(serializeLoan(row!), 201)
  },
)

app.openapi(
  createRoute({
    method: 'post',
    path: '/items/{id}/return',
    tags: ['loans'],
    summary: 'Marca como devuelto el préstamo activo del item',
    request: { params: IdParam },
    responses: {
      200: json(LoanSchema, 'Préstamo cerrado'),
      404: json(ErrorSchema, 'El item no tiene ningún préstamo abierto'),
    },
  }),
  async (c) => {
    const [row] = await db
      .update(loans)
      .set({ returnedAt: new Date() })
      .where(
        and(
          eq(loans.itemId, c.req.valid('param').id),
          eq(loans.userId, c.get('userId')),
          isNull(loans.returnedAt),
          isNull(loans.deletedAt),
        ),
      )
      .returning()
    if (!row) return c.json({ error: 'no_active_loan' }, 404)
    return c.json(serializeLoan(row), 200)
  },
)

app.openapi(
  createRoute({
    method: 'get',
    path: '/items/{id}/loans',
    tags: ['loans'],
    summary: 'Historial de préstamos de un item',
    request: { params: IdParam },
    responses: { 200: json(z.array(LoanSchema), 'Préstamos, del más reciente al más antiguo') },
  }),
  async (c) => {
    const rows = await db
      .select()
      .from(loans)
      .where(
        and(
          eq(loans.itemId, c.req.valid('param').id),
          eq(loans.userId, c.get('userId')),
          isNull(loans.deletedAt),
        ),
      )
      .orderBy(desc(loans.lentAt))
    return c.json(rows.map(serializeLoan), 200)
  },
)

export default app
