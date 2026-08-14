import { serve } from '@hono/node-server'
import { app } from './app'
import { env } from './env'

serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.log(`noma-memory-api escuchando en http://localhost:${info.port}`)
  console.log(`  docs   → http://localhost:${info.port}/docs`)
  console.log(`  spec   → http://localhost:${info.port}/openapi.json`)
})
