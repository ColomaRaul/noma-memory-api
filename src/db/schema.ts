import { sql } from 'drizzle-orm'
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

/**
 * Columnas presentes en toda tabla sincronizable.
 *
 * `updatedAt` alimenta `GET /sync?since=`, y `deletedAt` hace que los borrados
 * sean lógicos: si la fila desapareciera de verdad, el cliente offline no
 * tendría forma de enterarse de que ya no existe.
 */
const syncColumns = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  deletedAt: timestamp({ withTimezone: true }),
}

export const users = pgTable('users', {
  id: uuid().primaryKey().defaultRandom(),
  email: text().notNull().unique(),
  appleSub: text().unique(),
  googleSub: text().unique(),
  createdAt: syncColumns.createdAt,
  updatedAt: syncColumns.updatedAt,
})

/** Un contenedor lógico: "Mi nevera", "Banda de música", "Mi armario". */
export const spaces = pgTable(
  'spaces',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    icon: text(),
    /** fridge | storage | wardrobe | generic — texto, no enum: añadir tipos no debe costar una migración. */
    kind: text().notNull().default('generic'),
    ...syncColumns,
  },
  (t) => [index('spaces_user_updated_idx').on(t.userId, t.updatedAt)],
)

/** Alguien a quien prestas cosas. */
export const people = pgTable(
  'people',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    contact: text(),
    ...syncColumns,
  },
  (t) => [index('people_user_updated_idx').on(t.userId, t.updatedAt)],
)

/**
 * Un objeto físico concreto.
 *
 * Deliberadamente NO existe una columna `quantity`: cinco baquetas iguales son
 * cinco filas. Cada objeto tiene identidad propia y su propio historial de
 * préstamos, que es justo lo que se pierde al agregar por cantidad.
 *
 * Un item vive en un único `spaceId`. No hay multi-ubicación.
 */
export const items = pgTable(
  'items',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    spaceId: uuid()
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    category: text(),
    notes: text(),
    photoUrl: text(),
    /** Dispara la notificación local en el cliente. Columna real porque se consulta e indexa. */
    expiresAt: timestamp({ withTimezone: true }),
    /** Campos libres según categoría. Lo que no dispara avisos ni se filtra vive aquí. */
    attributes: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    ...syncColumns,
  },
  (t) => [
    index('items_user_updated_idx').on(t.userId, t.updatedAt),
    index('items_space_idx').on(t.spaceId),
    index('items_expires_idx').on(t.userId, t.expiresAt),
  ],
)

/**
 * Historial completo de préstamos, no solo el activo. Permite responder
 * "¿a quién le presté esto la última vez?" además de "¿dónde está ahora?".
 */
export const loans = pgTable(
  'loans',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    itemId: uuid()
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    personId: uuid()
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    lentAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    dueAt: timestamp({ withTimezone: true }),
    returnedAt: timestamp({ withTimezone: true }),
    notes: text(),
    ...syncColumns,
  },
  (t) => [
    index('loans_user_updated_idx').on(t.userId, t.updatedAt),
    index('loans_item_idx').on(t.itemId),
    // Un item no puede estar prestado dos veces a la vez. La base de datos lo
    // garantiza; no depende de que la aplicación se acuerde de comprobarlo.
    uniqueIndex('loans_one_active_per_item_idx')
      .on(t.itemId)
      .where(sql`${t.returnedAt} is null and ${t.deletedAt} is null`),
  ],
)

/**
 * Un gasto: un evento que ocurrió, con importe y fecha.
 *
 * Tabla aparte de `items` a propósito. Un item es una cosa que existe en un
 * sitio y tiene estado (prestada, caducando); un gasto es algo que pasó y no
 * vuelve a pasar. Meterlos juntos dejaría media tabla a null en cada fila.
 *
 * Se tocan por `itemId`: comprar el producto de la nevera es literalmente un
 * gasto. Y por `spaceId`, que responde "cuánto me he gastado en la banda".
 * Ambos opcionales — la mayoría de gastos no compran un objeto inventariable.
 */
export const expenses = pgTable(
  'expenses',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /**
     * Importe en la unidad mínima de la moneda (céntimos), como entero.
     * Nunca coma flotante: 0.1 + 0.2 no es 0.3, y en dinero eso son bugs reales.
     * Negativo = devolución o reembolso.
     */
    amountCents: integer().notNull(),
    currency: text().notNull().default('EUR'),
    category: text(),
    merchant: text(),
    /** Cuándo se gastó, que no tiene por qué ser cuándo se registró. */
    occurredAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    notes: text(),
    itemId: uuid().references(() => items.id, { onDelete: 'set null' }),
    spaceId: uuid().references(() => spaces.id, { onDelete: 'set null' }),
    ...syncColumns,
  },
  (t) => [
    index('expenses_user_updated_idx').on(t.userId, t.updatedAt),
    index('expenses_user_occurred_idx').on(t.userId, t.occurredAt),
    index('expenses_category_idx').on(t.userId, t.category),
  ],
)

/** Enlace público de solo lectura sobre un espacio (el inventario de la banda). */
export const shares = pgTable(
  'shares',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    spaceId: uuid()
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    token: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    createdAt: syncColumns.createdAt,
    updatedAt: syncColumns.updatedAt,
  },
  (t) => [index('shares_space_idx').on(t.spaceId)],
)
