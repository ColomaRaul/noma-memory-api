import { createRoute, z } from '@hono/zod-openapi'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { db, schema } from '../db'
import { createRouter, jsonRes as json } from '../router'
import { ErrorSchema, IdParam, SpaceCreateSchema, SpaceSchema, SpaceUpdateSchema } from '../schemas'
import { serializeSpace } from '../serialize'

const app = createRouter()
const { spaces } = schema

const notFound = json(ErrorSchema, 'Espacio no encontrado')

app.openapi(
  createRoute({
    method: 'get',
    path: '/spaces',
    tags: ['spaces'],
    summary: 'Lista los espacios del usuario',
    responses: { 200: json(z.array(SpaceSchema), 'Espacios') },
  }),
  async (c) => {
    const rows = await db
      .select()
      .from(spaces)
      .where(and(eq(spaces.userId, c.get('userId')), isNull(spaces.deletedAt)))
      .orderBy(asc(spaces.name))
    return c.json(rows.map(serializeSpace), 200)
  },
)

app.openapi(
  createRoute({
    method: 'post',
    path: '/spaces',
    tags: ['spaces'],
    summary: 'Crea un espacio',
    request: { body: { content: { 'application/json': { schema: SpaceCreateSchema } } } },
    responses: { 201: json(SpaceSchema, 'Espacio creado') },
  }),
  async (c) => {
    const body = c.req.valid('json')
    const [row] = await db
      .insert(spaces)
      .values({
        userId: c.get('userId'),
        name: body.name,
        icon: body.icon ?? null,
        kind: body.kind,
      })
      .returning()
    return c.json(serializeSpace(row!), 201)
  },
)

app.openapi(
  createRoute({
    method: 'get',
    path: '/spaces/{id}',
    tags: ['spaces'],
    summary: 'Obtiene un espacio',
    request: { params: IdParam },
    responses: { 200: json(SpaceSchema, 'Espacio'), 404: notFound },
  }),
  async (c) => {
    const row = await db.query.spaces.findFirst({
      where: and(
        eq(spaces.id, c.req.valid('param').id),
        eq(spaces.userId, c.get('userId')),
        isNull(spaces.deletedAt),
      ),
    })
    if (!row) return c.json({ error: 'not_found' }, 404)
    return c.json(serializeSpace(row), 200)
  },
)

app.openapi(
  createRoute({
    method: 'patch',
    path: '/spaces/{id}',
    tags: ['spaces'],
    summary: 'Actualiza un espacio',
    request: {
      params: IdParam,
      body: { content: { 'application/json': { schema: SpaceUpdateSchema } } },
    },
    responses: { 200: json(SpaceSchema, 'Espacio actualizado'), 404: notFound },
  }),
  async (c) => {
    const body = c.req.valid('json')
    const [row] = await db
      .update(spaces)
      .set({
        ...(body.name !== undefined && { name: body.name }),
        ...(body.icon !== undefined && { icon: body.icon ?? null }),
        ...(body.kind !== undefined && { kind: body.kind }),
      })
      .where(
        and(
          eq(spaces.id, c.req.valid('param').id),
          eq(spaces.userId, c.get('userId')),
          isNull(spaces.deletedAt),
        ),
      )
      .returning()
    if (!row) return c.json({ error: 'not_found' }, 404)
    return c.json(serializeSpace(row), 200)
  },
)

app.openapi(
  createRoute({
    method: 'delete',
    path: '/spaces/{id}',
    tags: ['spaces'],
    summary: 'Borra un espacio (lógico)',
    request: { params: IdParam },
    responses: { 200: json(SpaceSchema, 'Espacio borrado'), 404: notFound },
  }),
  async (c) => {
    const [row] = await db
      .update(spaces)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(spaces.id, c.req.valid('param').id),
          eq(spaces.userId, c.get('userId')),
          isNull(spaces.deletedAt),
        ),
      )
      .returning()
    if (!row) return c.json({ error: 'not_found' }, 404)
    return c.json(serializeSpace(row), 200)
  },
)

export default app
