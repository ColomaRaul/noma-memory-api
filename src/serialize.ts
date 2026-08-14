import type { expenses, items, loans, people, spaces } from './db/schema'

type Row<T extends { $inferSelect: unknown }> = T['$inferSelect']

const iso = (d: Date | null) => (d === null ? null : d.toISOString())

export const serializeSpace = (r: Row<typeof spaces>) => ({
  id: r.id,
  name: r.name,
  icon: r.icon,
  kind: r.kind,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  deletedAt: iso(r.deletedAt),
})

export const serializePerson = (r: Row<typeof people>) => ({
  id: r.id,
  name: r.name,
  contact: r.contact,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  deletedAt: iso(r.deletedAt),
})

export const serializeItem = (r: Row<typeof items>) => ({
  id: r.id,
  spaceId: r.spaceId,
  name: r.name,
  category: r.category,
  notes: r.notes,
  photoUrl: r.photoUrl,
  expiresAt: iso(r.expiresAt),
  attributes: r.attributes,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  deletedAt: iso(r.deletedAt),
})

export const serializeLoan = (r: Row<typeof loans>) => ({
  id: r.id,
  itemId: r.itemId,
  personId: r.personId,
  lentAt: r.lentAt.toISOString(),
  dueAt: iso(r.dueAt),
  returnedAt: iso(r.returnedAt),
  notes: r.notes,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  deletedAt: iso(r.deletedAt),
})

export const serializeExpense = (r: Row<typeof expenses>) => ({
  id: r.id,
  amountCents: r.amountCents,
  currency: r.currency,
  category: r.category,
  merchant: r.merchant,
  occurredAt: r.occurredAt.toISOString(),
  notes: r.notes,
  itemId: r.itemId,
  spaceId: r.spaceId,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  deletedAt: iso(r.deletedAt),
})

/** Convierte una fecha ISO opcional del cuerpo de la petición a Date. */
export const toDate = (v: string | null | undefined) =>
  v === undefined ? undefined : v === null ? null : new Date(v)
