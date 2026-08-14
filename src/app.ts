import { swaggerUI } from '@hono/swagger-ui'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { devAuth } from './middleware/devAuth'
import { createRouter } from './router'
import expensesRoutes from './routes/expenses'
import itemsRoutes from './routes/items'
import peopleRoutes from './routes/people'
import spacesRoutes from './routes/spaces'
import syncRoutes from './routes/sync'

export const app = createRouter()

app.use('*', logger())
app.use('*', cors())

app.get('/health', (c) => c.json({ ok: true }))

// Todo lo que hay debajo va atribuido a un usuario. Hoy es el usuario fijo de
// desarrollo; en F5 este middleware se sustituye por la verificación del JWT.
app.use('/spaces/*', devAuth)
app.use('/spaces', devAuth)
app.use('/items/*', devAuth)
app.use('/items', devAuth)
app.use('/people/*', devAuth)
app.use('/people', devAuth)
app.use('/expenses/*', devAuth)
app.use('/expenses', devAuth)
app.use('/sync', devAuth)

app.route('/', spacesRoutes)
app.route('/', itemsRoutes)
app.route('/', peopleRoutes)
app.route('/', expensesRoutes)
app.route('/', syncRoutes)

export const openApiConfig = {
  openapi: '3.0.3',
  info: {
    version: '0.1.0',
    title: 'noma-memory API',
    description:
      'Fuente de verdad de noma-memory. Consumida por tres clientes nativos: iOS, Android y web, ' +
      'que generan su cliente HTTP a partir de este documento.',
  },
} as const

// 3.0 y no 3.1 a propósito: es lo que mejor soportan los tres generadores de
// cliente que usamos (swift-openapi-generator, openapi-generator para Kotlin y
// openapi-typescript).
app.doc('/openapi.json', openApiConfig)
app.get('/docs', swaggerUI({ url: '/openapi.json' }))
