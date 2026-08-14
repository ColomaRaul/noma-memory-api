# noma-memory-api

Backend y **fuente de verdad** de noma-memory. Expone una API REST consumida por tres clientes nativos: iOS, Android y web.

---

## Qué es noma-memory

Un inventario de tu entorno físico. La idea es registrar cosas que hoy se quedan en la cabeza o en notas sueltas:

- **A quién le has dejado una prenda** y desde cuándo.
- **Qué hay en la nevera** y cuándo caduca, con aviso antes de que se ponga malo.
- **Qué material tiene la banda de música**, consultable por otras personas.
- **En qué se va el dinero cada mes**, registrado a mano según se gasta.

Los tres primeros son el mismo objeto con distinta ropa, así que comparten un modelo único y genérico. El gasto es otra forma —un evento, no una cosa— y por eso vive en su propia tabla, conectada opcionalmente con las demás.

El principio de diseño que lo gobierna todo: **registrar algo tiene que costar segundos, no minutos**. Si dar de alta un producto de la nevera obliga a abrir la app, buscar el espacio y rellenar un formulario, la app se abandona en dos semanas. Por eso las superficies de captura rápida del sistema operativo (Centro de Control, Atajos, Siri, widgets en iOS; Quick Settings y App Shortcuts en Android) no son un extra de la fase final: son el producto.

## Arquitectura general

Cuatro repos independientes:

| Repo | Rol |
|---|---|
| `noma-memory-api` | Backend, base de datos, contrato. **Este repo.** |
| `noma-memory-ios` | App nativa Swift / SwiftUI |
| `noma-memory-android` | App nativa Kotlin / Compose |
| `noma-memory-web` | SPA React + TypeScript |

Todo es **nativo por decisión explícita**. Las superficies de captura rápida no existen en ningún framework multiplataforma: hay que escribirlas en Swift y en Kotlin de todos modos, así que un framework híbrido perdería su principal ventaja y añadiría una capa de por medio.

### El contrato es lo que se comparte, no el código

Este repo commitea un **`openapi.json`** en la raíz. Los otros tres generan su cliente HTTP a partir de ese fichero:

- iOS → [`swift-openapi-generator`](https://github.com/apple/swift-openapi-generator) (oficial de Apple)
- Android → `openapi-generator` con cliente Ktor
- Web → `openapi-typescript` + `openapi-fetch`

Cambiar un campo aquí y regenerar hace que los tres compiladores señalen exactamente qué se ha roto. Es lo que evita que cuatro repos se desincronicen.

**El spec no se escribe a mano.** Los esquemas se definen con Zod y `@hono/zod-openapi` emite el `openapi.json` desde el mismo código que valida las peticiones en runtime. Si no puede divergir del código, no diverge.

## Stack

- **Runtime**: Node.js + TypeScript
- **Framework**: [Hono](https://hono.dev) — mínimo, rápido, buen soporte OpenAPI
- **Base de datos**: PostgreSQL
- **ORM**: [Drizzle](https://orm.drizzle.team) — migraciones en SQL legible
- **Validación / spec**: Zod + `@hono/zod-openapi`
- **Ficheros**: almacenamiento S3-compatible (Cloudflare R2) para las fotos
- **Auth**: Sign in with Apple + Google → JWT propios

TypeScript porque de los tres clientes uno ya va a ser TypeScript sí o sí. Postgres porque las consultas naturales del producto son relacionales de libro ("qué caduca esta semana", "qué tengo prestado y a quién") y porque `jsonb` cubre los atributos libres por tipo de item sin migrar el esquema cada vez que aparece una categoría nueva.

## Modelo de datos

### Reglas del dominio

1. **Un item vive en un único espacio.** No hay items en varios sitios a la vez.
2. **No hay campo cantidad.** Cinco baquetas iguales son cinco filas distintas. Cada objeto físico es una fila con su propia identidad y su propio historial de préstamos. (Consecuencia de UI: los clientes ofrecen "crear N copias" en el alta.)
3. **Lo que dispara avisos es columna real**, no `jsonb`. Todo lo demás va en atributos libres.
4. **Los items y los gastos son formas distintas.** Un item es una cosa que existe en un sitio y tiene estado; un gasto es un evento que ocurrió y no vuelve a ocurrir. Tablas separadas, unidas por referencias opcionales.
5. **El dinero es entero en céntimos**, jamás coma flotante, y la moneda es una columna, no una suposición.

### Tablas

```
users
  id, email, apple_sub, google_sub, created_at, updated_at

spaces               -- "Mi nevera", "Banda de música", "Mi armario"
  id, user_id, name, icon, kind, created_at, updated_at, deleted_at

people               -- a quién prestas cosas
  id, user_id, name, contact, created_at, updated_at, deleted_at

items
  id, user_id, space_id, name, category, notes, photo_url,
  expires_at,        -- nullable; dispara notificación
  attributes,        -- jsonb; campos libres según categoría
  created_at, updated_at, deleted_at

loans                -- historial completo, no solo el préstamo activo
  id, item_id, person_id, lent_at, due_at, returned_at, notes,
  created_at, updated_at, deleted_at

expenses             -- un evento con importe y fecha
  id, user_id, amount_cents, currency, category, merchant,
  occurred_at,       -- cuándo se gastó, no cuándo se registró
  notes,
  item_id,           -- opcional: si el gasto fue comprar una cosa concreta
  space_id,          -- opcional: "cuánto me he gastado en la banda"
  created_at, updated_at, deleted_at

shares               -- enlace público de solo lectura de un espacio
  id, space_id, token, expires_at, created_at, revoked_at
```

`loans` lleva un índice único parcial sobre `item_id` con `returned_at IS NULL`: un item no puede estar prestado dos veces a la vez, y a la vez conservas todo el historial ("¿a quién le presté esto la última vez?").

### Sync desde el día uno

Meter sincronización offline a posteriori es doloroso, y prepararla ahora cuesta tres decisiones de esquema:

- `updated_at` en toda tabla sincronizable.
- **Borrado lógico** (`deleted_at`) en vez de físico — si no, el cliente no puede saber que algo desapareció.
- Endpoint `GET /sync?since=<timestamp>` que devuelve todo lo cambiado, incluidos los borrados.

Los clientes móviles mantienen caché local y una cola de cambios pendientes. Deben poder funcionar sin cobertura.

### Notificaciones: locales, no push

Las fechas de caducidad se conocen al guardar el producto, así que **el propio móvil programa el aviso**. No hace falta APNs, ni FCM, ni un scheduler en el servidor. El push se añadirá solo cuando haya que avisar de algo impredecible ("Ana te ha devuelto la chaqueta").

## Endpoints previstos

```
POST   /auth/apple            intercambia identity token por JWT
POST   /auth/google
POST   /auth/refresh

GET    /spaces
POST   /spaces
GET    /spaces/:id
PATCH  /spaces/:id
DELETE /spaces/:id

GET    /items                 ?space_id= &expiring_before= &lent=true
POST   /items                 ?copies=N  crea N filas idénticas
GET    /items/:id
PATCH  /items/:id
DELETE /items/:id

POST   /items/:id/loan        { person_id, due_at? }
POST   /items/:id/return

GET    /people
POST   /people
PATCH  /people/:id
DELETE /people/:id

GET    /expenses             ?from= &to= &category= &spaceId=
POST   /expenses
GET    /expenses/{id}
PATCH  /expenses/{id}
DELETE /expenses/{id}
GET    /expenses/summary     ?groupBy=month|category|space &tz= &from= &to=

POST   /uploads               devuelve URL prefirmada para subir foto

GET    /sync?since=           delta de todo lo cambiado

POST   /spaces/:id/share      genera token público
GET    /public/:token         inventario de solo lectura, SIN auth
```

## Puesta en marcha

```bash
cp .env.example .env
npm install
npm run db:up      # Postgres en Docker, puerto 5433
npm run db:push    # crea las tablas desde src/db/schema.ts
npm run dev        # http://localhost:3000  ·  docs en /docs
npm run openapi    # regenera openapi.json tras tocar los esquemas
```

Para empezar de cero: `docker compose down -v && npm run db:up && npm run db:push`.

## Roadmap

- [x] **F1 — Cimientos**: esqueleto Hono, Drizzle, Postgres en Docker, `openapi.json` generándose desde los esquemas Zod.
- [x] **F2 — Modelo**: tablas, campos de sync, borrado lógico.
- [x] **F3 — CRUD**: spaces, items, people. Auth de desarrollo con usuario fijo.
- [x] **F4 — Préstamos**: `/loan`, `/return`, historial, filtro `?lent=`.
- [x] **F5 — Sync**: `/sync?since=` devolviendo delta con borrados incluidos.
- [x] **F6 — Gastos**: CRUD y `/expenses/summary` por mes, categoría o espacio.
- [ ] **F7 — Auth**: Sign in with Apple, JWT, aislamiento real por usuario. Sustituye `src/middleware/devAuth.ts`.
- [ ] **F8 — Fotos**: subida a R2 con URL prefirmada.
- [ ] **F9 — Compartir**: tokens públicos para el inventario de la banda.
- [ ] **F10 — Gastos recurrentes**: suscripciones y domiciliaciones que se repiten solas.

### Fuera de alcance, a propósito

**Conexión bancaria automática** (PSD2, agregadores tipo GoCardless o Tink). Convierte esto en una app de finanzas, con su coste recurrente y su papeleo regulatorio. El registro manual desde un botón del Centro de Control cubre el caso real sin nada de eso.

## Orden de construcción del producto

1. **API** (este repo) — bloquea a los otros tres.
2. **iOS** — con App Intents desde el principio.
3. **Web** — además cubre Android provisionalmente como PWA.
4. **Android nativo** — cuando se quiera el Quick Settings Tile de verdad.
