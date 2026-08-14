import { OpenAPIHono, type z } from '@hono/zod-openapi'
import type { AppEnv } from './schemas'

/**
 * Todo router se crea aquí para que compartan el mismo `defaultHook`: un fallo
 * de validación devuelve siempre un 400 con la misma forma, en lugar del error
 * crudo de Zod que cada cliente tendría que interpretar por su cuenta.
 */
export const createRouter = () =>
  new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json(
          {
            error: 'validation_error',
            detail: result.error.issues
              .map((i) => `${i.path.join('.') || '(raíz)'}: ${i.message}`)
              .join('; '),
          },
          400,
        )
      }
    },
  })

/** Azúcar para declarar una respuesta JSON en `createRoute`. */
export const jsonRes = (schema: z.ZodType, description: string) => ({
  description,
  content: { 'application/json': { schema } },
})
