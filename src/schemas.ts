import { z } from '@hono/zod-openapi'

/** Variables que el middleware de auth deja disponibles en el contexto. */
export type AppEnv = { Variables: { userId: string } }

export const ErrorSchema = z
  .object({ error: z.string(), detail: z.string().optional() })
  .openapi('Error')

export const IdParam = z.object({
  id: z.uuid().openapi({ param: { name: 'id', in: 'path' } }),
})

// ---------------------------------------------------------------- Spaces

export const SpaceSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    icon: z.string().nullable(),
    kind: z.string(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    deletedAt: z.iso.datetime().nullable(),
  })
  .openapi('Space')

export const SpaceCreateSchema = z
  .object({
    name: z.string().min(1),
    icon: z.string().nullish(),
    kind: z.enum(['fridge', 'storage', 'wardrobe', 'generic']).default('generic'),
  })
  .openapi('SpaceCreate')

export const SpaceUpdateSchema = SpaceCreateSchema.partial().openapi('SpaceUpdate')

// ---------------------------------------------------------------- People

export const PersonSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    contact: z.string().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    deletedAt: z.iso.datetime().nullable(),
  })
  .openapi('Person')

export const PersonCreateSchema = z
  .object({ name: z.string().min(1), contact: z.string().nullish() })
  .openapi('PersonCreate')

export const PersonUpdateSchema = PersonCreateSchema.partial().openapi('PersonUpdate')

// ---------------------------------------------------------------- Items

export const ItemSchema = z
  .object({
    id: z.uuid(),
    spaceId: z.uuid(),
    name: z.string(),
    category: z.string().nullable(),
    notes: z.string().nullable(),
    photoUrl: z.string().nullable(),
    expiresAt: z.iso.datetime().nullable(),
    attributes: z.record(z.string(), z.unknown()),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    deletedAt: z.iso.datetime().nullable(),
  })
  .openapi('Item')

export const ItemCreateSchema = z
  .object({
    spaceId: z.uuid(),
    name: z.string().min(1),
    category: z.string().nullish(),
    notes: z.string().nullish(),
    photoUrl: z.string().nullish(),
    expiresAt: z.iso.datetime().nullish(),
    attributes: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi('ItemCreate')

export const ItemUpdateSchema = ItemCreateSchema.partial().openapi('ItemUpdate')

export const ItemListQuery = z.object({
  spaceId: z.uuid().optional().openapi({ param: { name: 'spaceId', in: 'query' } }),
  expiringBefore: z.iso
    .datetime()
    .optional()
    .openapi({ param: { name: 'expiringBefore', in: 'query' } }),
  lent: z
    .enum(['true', 'false'])
    .optional()
    .openapi({ param: { name: 'lent', in: 'query' } }),
})

/**
 * `copies` cubre el alta en lote. Al no existir campo cantidad, registrar cinco
 * baquetas son cinco filas — pero no deben ser cinco formularios.
 */
export const ItemCreateQuery = z.object({
  copies: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(1)
    .openapi({ param: { name: 'copies', in: 'query' } }),
})

// ---------------------------------------------------------------- Loans

export const LoanSchema = z
  .object({
    id: z.uuid(),
    itemId: z.uuid(),
    personId: z.uuid(),
    lentAt: z.iso.datetime(),
    dueAt: z.iso.datetime().nullable(),
    returnedAt: z.iso.datetime().nullable(),
    notes: z.string().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    deletedAt: z.iso.datetime().nullable(),
  })
  .openapi('Loan')

export const LoanCreateSchema = z
  .object({
    personId: z.uuid(),
    dueAt: z.iso.datetime().nullish(),
    notes: z.string().nullish(),
  })
  .openapi('LoanCreate')

// ---------------------------------------------------------------- Expenses

export const ExpenseSchema = z
  .object({
    id: z.uuid(),
    amountCents: z.int(),
    currency: z.string(),
    category: z.string().nullable(),
    merchant: z.string().nullable(),
    occurredAt: z.iso.datetime(),
    notes: z.string().nullable(),
    itemId: z.uuid().nullable(),
    spaceId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    deletedAt: z.iso.datetime().nullable(),
  })
  .openapi('Expense')

export const ExpenseCreateSchema = z
  .object({
    amountCents: z.int().openapi({
      description: 'Importe en céntimos. 14,50 € son 1450. Negativo = devolución.',
      example: 1450,
    }),
    currency: z.string().length(3).default('EUR'),
    category: z.string().nullish(),
    merchant: z.string().nullish(),
    /** Por defecto, ahora: el caso común es registrar el gasto al hacerlo. */
    occurredAt: z.iso.datetime().nullish(),
    notes: z.string().nullish(),
    itemId: z.uuid().nullish(),
    spaceId: z.uuid().nullish(),
  })
  .openapi('ExpenseCreate')

export const ExpenseUpdateSchema = ExpenseCreateSchema.partial().openapi('ExpenseUpdate')

export const ExpenseListQuery = z.object({
  from: z.iso.datetime().optional().openapi({ param: { name: 'from', in: 'query' } }),
  to: z.iso.datetime().optional().openapi({ param: { name: 'to', in: 'query' } }),
  category: z.string().optional().openapi({ param: { name: 'category', in: 'query' } }),
  spaceId: z.uuid().optional().openapi({ param: { name: 'spaceId', in: 'query' } }),
})

export const ExpenseSummaryQuery = ExpenseListQuery.extend({
  groupBy: z
    .enum(['month', 'category', 'space'])
    .default('month')
    .openapi({ param: { name: 'groupBy', in: 'query' } }),
  /** El mes al que pertenece un gasto depende de la zona horaria de quien lo hizo. */
  tz: z
    .string()
    .default('Europe/Madrid')
    .openapi({ param: { name: 'tz', in: 'query' } }),
})

const BucketSchema = z.object({
  key: z.string(),
  currency: z.string(),
  totalCents: z.int(),
  count: z.int(),
})

export const ExpenseSummarySchema = z
  .object({
    groupBy: z.string(),
    /**
     * Los totales se desglosan por moneda en vez de sumarse en una sola cifra:
     * sumar euros con libras daría un número que parece correcto y no lo es.
     */
    totals: z.array(BucketSchema.omit({ key: true })),
    groups: z.array(BucketSchema),
  })
  .openapi('ExpenseSummary')

// ---------------------------------------------------------------- Sync

export const SyncQuery = z.object({
  since: z.iso.datetime().optional().openapi({ param: { name: 'since', in: 'query' } }),
})

export const SyncResponseSchema = z
  .object({
    serverTime: z.iso.datetime(),
    spaces: z.array(SpaceSchema),
    items: z.array(ItemSchema),
    people: z.array(PersonSchema),
    loans: z.array(LoanSchema),
    expenses: z.array(ExpenseSchema),
  })
  .openapi('SyncResponse')
