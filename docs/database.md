# 🗄️ Base de datos y control de acceso

El bot guarda todo en **un archivo SQLite local**: `data/bhk.db`. No hay que
instalar ni configurar ningún servidor, y ya no se usa MySQL.

- El archivo y la carpeta se crean solos al arrancar.
- Está en `.gitignore`: nunca se sube a GitHub.
- Para respaldarlo, copia `data/bhk.db` (y sus `-wal`/`-shm` si el bot está activo).

## Requisito

`node:sqlite` viene incluido en Node.js:

| Node | Uso |
|---|---|
| 24+ | Funciona sin flags (recomendado) |
| 22.5 – 23.3 | `node --experimental-sqlite bhk-bot.js` |
| 20 | No incluye `node:sqlite` |

Si el motor no está disponible, el bot arranca igual: desactiva el registro y
el control de acceso, y lo avisa una sola vez en la terminal.

## Configuración (.env)

```bash
# Ruta del archivo (opcional; por defecto data/bhk.db)
DB_FILE=data/bhk.db

# activado -> solo usuarios y grupos activados
# abierto  -> responde a cualquiera (comportamiento anterior)
ACCESO=activado

# Números administradores, separados por coma (solo dígitos)
OWNER_NUMBER=51987654321

# Código alternativo de activación (opcional: #bot on activa el propio chat)
ACTIVATION_CODE=
```

## Cómo funciona el acceso

`src/services/accessService.js` decide, antes de cualquier comando:

| Mensaje | ¿Pasa? |
|---|---|
| Escrito desde la propia cuenta del bot (`fromMe`) | ✅ siempre |
| Número en `OWNER_NUMBER` | ✅ siempre (y queda activo) |
| Privado de un número con `estado = 'activo'` | ✅ |
| Privado de un número `pendiente` | ❌ (aviso con instrucciones, 1 vez cada 10 min) |
| Grupo con `estado = 'activo'` | ✅ |
| Grupo `pendiente` | ❌ en silencio |
| Cualquiera si `ACCESO=abierto` | ✅ |
| Base local caída | ✅ (degradación elegante) |

Los números y grupos se **registran solos** la primera vez que escriben, con
estado `pendiente`. Así puedes verlos con `.usuarios` / `.grupos` y activarlos.

## Comandos

| Comando | Quién | Qué hace |
|---|---|---|
| `#bot on` / `#actibot` | cualquiera (privado) | Activa su número |
| `#bot on` | admin | Activa el grupo donde se escribe |
| `#bot off` | cualquiera (privado) / admin | Apaga ese chat o grupo |
| `#reg` | cualquiera (privado) | Flujo nombre + alias, guarda la fecha interna |
| `#perfil` | cualquiera (privado) | Ficha del usuario registrado |
| `.activar <código>` | cualquiera (privado) | Alternativa con `ACTIVATION_CODE` |
| `.activar <número>` | admin | Activa un número directamente |
| `.desactivar <número>` | admin | Lo devuelve a `pendiente` |
| `.activar-grupo` | admin | Activa el grupo actual (o el ID indicado) |
| `.usuarios` | admin | Últimos 25 números con su estado |
| `.grupos` | admin | Últimos 25 grupos con su estado |
| `.acceso` | admin | Modo, archivo y conteos |

> Admin = mensajes `fromMe` o números de `OWNER_NUMBER`.

## Tablas

### `usuarios`

| Columna | Tipo | Descripción |
|---|---|---|
| `id` | INTEGER PK | ID interno |
| `id_usuario` | TEXT UNIQUE | Identificador del chat (`51987654321@c.us`) |
| `nombre` | TEXT | Nombre real que escribe el usuario en `#reg` |
| `alias` | TEXT UNIQUE | Alias elegido en `#reg` (2 a 20 caracteres) |
| `registrado_en` | TEXT | Fecha interna del `#reg` (la que muestra `#perfil`) |
| `estado` | TEXT | `pendiente` o `activo` |
| `activado_por` | TEXT | `owner`, `admin`, `codigo`, `bot-on` o `bot-off` |
| `activado_en` | TEXT | Fecha de activación |
| `created_at` / `updated_at` | TEXT | Fechas de primer contacto y último cambio |

### `grupos`

| Columna | Tipo | Descripción |
|---|---|---|
| `id` | INTEGER PK | ID interno |
| `id_grupo` | TEXT UNIQUE | `120363000000000000@g.us` |
| `nombre` | TEXT | Nombre del grupo (si se conoce) |
| `estado` | TEXT | `pendiente` o `activo` |
| `activado_por` / `activado_en` | TEXT | Quién y cuándo |

### `uso_bot`

| Columna | Tipo | Descripción |
|---|---|---|
| `id` | INTEGER PK | ID interno |
| `id_usuario` | TEXT | Quién usó el comando |
| `comando` | TEXT | Comando ejecutado (`ia`, `tiktok`, ...) |
| `created_at` | TEXT | Cuándo |

## Servicios

- `src/config/database.js` — abre el archivo, crea las tablas y expone `all/get/run`
- `src/services/userService.js` — registro, perfil (`registrarPerfil`) y activación de números
- `src/commands/registro.js` — flujo `#reg` (nombre → alias) y ficha `#perfil`
- `src/services/groupService.js` — registro y activación de grupos
- `src/services/accessService.js` — compuerta de acceso
- `src/services/usageService.js` — `logUsage(comando, usuario)` (best-effort)

## Buenas prácticas

- Todas las consultas usan **parámetros** (`?`), sin concatenar SQL.
- Los servicios capturan errores y devuelven `null`/`false`; el bot nunca
  crashea por la base.
- Si añades tablas nuevas, créalas en `initializeDatabase()` para que se
  generen solas.
