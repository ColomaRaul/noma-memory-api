import { createRoute, z } from '@hono/zod-openapi'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { db, schema } from '../db'
import { createRouter, jsonRes as json } from '../router'
import {
  ErrorSchema,
  IdParam,
  PersonCreateSchema,
  PersonSchema,
  PersonUpdateSchema,
} from '../schemas'
import { serializePerson } from '../serialize'

const app = createRouter()
const { people } = schema

const notFound = json(ErrorSchema, 'Persona no encontrada')

app.openapi(
  createRoute({
    method: 'get',
    path: '/people',
    tags: ['people'],
    summary: 'Lista las personas',
    responses: { 200: json(z.array(PersonSchema), 'Personas') },
  }),
  async (c) => {
    const rows = await db
      .select()
      .from(people)
      .where(and(eq(people.userId, c.get('userId')), isNull(people.deletedAt)))
      .orderBy(asc(people.name))
    return c.json(rows.map(serializePerson), 200)
  },
)

app.openapi(
  createRoute({
    method: 'post',
    path: '/people',
    tags: ['people'],
    summary: 'Crea una persona',
    request: { body: { content: { 'application/json': { schema: PersonCreateSchema } } } },
    responses: { 201: json(PersonSchema, 'Persona creada') },
  }),
  async (c) => {
    const body = c.req.valid('json')
    const [row] = await db
      .insert(people)
      .values({ userId: c.get('userId'), name: body.name, contact: body.contact ?? null })
      .returning()
    return c.json(serializePerson(row!), 201)
  },
)

app.openapi(
  createRoute({
    method: 'patch',
    path: '/people/{id}',
    tags: ['people'],
    summary: 'Actualiza una persona',
    request: {
      params: IdParam,
      body: { content: { 'application/json': { schema: PersonUpdateSchema } } },
    },
    responses: { 200: json(PersonSchema, 'Persona actualizada'), 404: notFound },
  }),
  async (c) => {
    const body = c.req.valid('json')
    const [row] = await db
      .update(people)
      .set({
        ...(body.name !== undefined && { name: body.name }),
        ...(body.contact !== undefined && { contact: body.contact ?? null }),
      })
      .where(
        and(
          eq(people.id, c.req.valid('param').id),
          eq(people.userId, c.get('userId')),
          isNull(people.deletedAt),
        ),
      )
      .returning()
    if (!row) return c.json({ error: 'not_found' }, 404)
    return c.json(serializePerson(row), 200)
  },
)

app.openapi(
  createRoute({
    method: 'delete',
    path: '/people/{id}',
    tags: ['people'],
    summary: 'Borra una persona (lógico)',
    request: { params: IdParam },
    responses: { 200: json(PersonSchema, 'Persona borrada'), 404: notFound },
  }),
  async (c) => {
    const [row] = await db
      .update(people)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(people.id, c.req.valid('param').id),
          eq(people.userId, c.get('userId')),
          isNull(people.deletedAt),
        ),
      )
      .returning()
    if (!row) return c.json({ error: 'not_found' }, 404)
    return c.json(serializePerson(row), 200)
  },
)

export default app
