# Validación automática

Qué controla CI, cómo ejecutar lo mismo en local y qué protege a las bases reales.

## Checks de CI

El workflow es [ci.yml](../../.github/workflows/ci.yml). Corre en cada PR hacia `main` y en cada push a `main`. Los tres jobs son independientes y van en paralelo.

| Check                   | Qué valida                                                                                                      | En local                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `Quality Checks`        | Formato, lint, pruebas unitarias y build                                                                        | Los comandos habituales |
| `Database Integrations` | Esquema, migraciones desde una base vacía y desde datos anteriores al MVP, e integraciones, sobre PostgreSQL 17 | `pnpm test:integration` |
| `Dependency Audit`      | Avisos de seguridad en dependencias de producción y de desarrollo                                               | `pnpm audit:deps`       |

La base de CI es un servicio del job: GitHub la crea vacía y la elimina al terminar. No usa secretos ni Neon.

### Checks obligatorios

El ruleset `Protect main` exige los tres checks para integrar en `main`, con la rama al día. Si uno falla, no se puede hacer el merge. Verificado en GitHub el 2026-12-27.

Si se renombra un job en `ci.yml`, hay que actualizar también el nombre en el ruleset: GitHub quedaría esperando un check que ya no existe.

## Integraciones con PostgreSQL

Hace falta Docker. Se crea una base descartable, se ejecuta todo y se elimina:

```powershell
docker run -d --name runvista-test-db -e POSTGRES_USER=runvista_test -e POSTGRES_PASSWORD=runvista_test -e POSTGRES_DB=runvista_test -p 127.0.0.1:55432:5432 postgres:17
$env:TEST_DATABASE_URL = "postgresql://runvista_test:runvista_test@127.0.0.1:55432/runvista_test"
pnpm test:integration
docker rm -f -v runvista-test-db
```

`pnpm test:integration` valida el esquema, genera el cliente de Prisma, marca la base, aplica las migraciones, verifica su estado y ejecuta los scripts. Los descubre solo, así que no hay un listado que mantener:

- `apps/api/tests/*.ts`
- `apps/api/src/modules/**/*.integration.ts`
- `apps/api/src/db/smoke-test.ts`

`tests/mvp-upgrade.ts` (E-1) crea y elimina su propia base en el mismo servidor, `runvista_test_e1_*`, con las mismas protecciones. Aplica las migraciones anteriores al MVP, siembra, aplica el resto y compara. Si se interrumpe, esa base puede quedar: se elimina con el contenedor.

Para repetir uno solo sobre una base ya preparada, desde `apps/api`: `pnpm exec tsx tests/<archivo>`.

`tests/run-write-concurrency.ts` prueba el candado por partida. No depende de esperas fijas para ordenar las operaciones: retiene el candado y lanza cada una cuando PostgreSQL muestra que la anterior ya está en la cola. Con la misma base, `pnpm exec tsx scripts/measure-write-timeouts.ts` repite las mediciones del [ADR 0009](../decisions/0009-candado-por-partida.md); tarda un minuto y no es una prueba.

`tests/run-write-identity.ts` reproduce la duplicación de altas (P-3) y prueba la identidad del [ADR 0012](../decisions/0012-identidad-de-escrituras.md). Retiene o corta el `COMMIT` en un proxy de red, y para el reinicio y la pausa levanta la API como proceso.

`tests/mvp-schema.ts` separa cuatro garantías sobre los índices del historial: que existan con sus columnas, que paginar devuelva lo correcto, que PostgreSQL elija un plan razonable con su configuración normal, y que cada índice alcance por sí solo. Esta última desaconseja los otros caminos con `SET LOCAL`, dentro de una transacción que se deshace. Al final elimina cada índice y exige que las dos últimas fallen. Es una corrección de estabilidad de B1.1: antes rechazaba cualquier ordenamiento, y `ANALYZE` estima con una muestra al azar.

`tests/run-history.ts` prueba el historial, la partida finalizada y el límite de frecuencia, con los servicios reales y por HTTP. `node --expose-gc --import tsx scripts/measure-history-growth.ts` repite las mediciones del [ADR 0010](../decisions/0010-historial-y-solo-lectura.md).

La pausa y la vuelta atrás ([ADR 0011](../decisions/0011-pausa-y-recuperacion.md)) se prueban con la API levantada como proceso y por HTTP:

- `tests/write-pause.ts` recorre la matriz de operaciones con `RUN_WRITES_PAUSED` activada y desactivada.
- `tests/write-permissions.ts` ejecuta los scripts de `infra/postgres` con un rol dueño y otro de ejecución: permisos normales y de la pausa, historial, roles inseguros, transacciones en curso, publicaciones y restauración.
- `tests/previous-api.ts` extrae la API de `277d0b2` con `git archive` y la ejecuta contra el esquema actual, siempre con la pausa. Necesita ese commit en el clon, por eso CI descarga el historial. Los paquetes propios son los de ese commit; las dependencias externas, las instaladas hoy.

Las dos últimas crean su propia base y sus propios roles, y los eliminan. El usuario de `TEST_DATABASE_URL` tiene que poder crear roles.

## Entorno local con datos sintéticos

Sirve para ensayar las etapas de B1 en adelante sin tocar producción. Usa la misma base descartable que las integraciones, con datos fijos.

```powershell
docker run -d --name runvista-local-db -e POSTGRES_USER=runvista_test -e POSTGRES_PASSWORD=runvista_test -e POSTGRES_DB=postgres -p 127.0.0.1:55433:5432 postgres:17
docker exec runvista-local-db createdb -U runvista_test runvista_test_local
$env:TEST_DATABASE_URL = "postgresql://runvista_test:runvista_test@127.0.0.1:55433/runvista_test_local"
pnpm --filter @runvista/api run db:local:prepare
pnpm --filter @runvista/api run db:local:seed
```

- `db:local:prepare` marca la base como descartable (solo si está vacía), aplica las migraciones y no escribe datos.
- `db:local:prepare --pre-mvp` aplica solo las migraciones anteriores al MVP. Para ensayar la actualización: ejecutarlo con esa opción, sembrar y volver a ejecutarlo sin ella.
- `db:local:seed` vuelve a crear siempre los mismos datos: 3 usuarios, 5 partidas en distintos estados, Pokémon en equipo, caja y cementerio, medallas y overlays v1 y v2, con y sin enlace de OBS. Borra las tablas de la aplicación antes de insertar, así que solo funciona sobre la base marcada. El borrado y las inserciones van en una sola transacción: si algo falla, quedan los datos anteriores.
- Imprime dos sesiones locales, del dueño y del colaborador, para probar permisos con dos navegadores. Son descartables y solo sirven para esa base. A diferencia del resto de los datos, se crean con la fecha real de ejecución y duran siete días; volver a sembrar genera otras e invalida las anteriores.
- Usa SQL parametrizado y solo columnas anteriores al MVP, así que sirve antes y después de sus migraciones. No se usan los modelos de Prisma, porque un cliente generado con un esquema más nuevo no funciona sobre el anterior.

## Protección de las bases reales

Estos scripts crean y borran datos. Todos se conectan con `openTestDatabase()`, y una prueba unitaria falla si alguno usa otro camino. No hay ninguna opción para desactivar los controles.

**Antes de conectar** ([test-database.ts](../../apps/api/src/db/test-database.ts)):

- Exige `TEST_DATABASE_URL`. Nunca usa `DATABASE_URL` ni lee `.env`.
- Rechaza `NODE_ENV=production`.
- Solo acepta `localhost`, `127.0.0.1` o `[::1]`, con puerto, usuario y contraseña explícitos.
- El nombre de la base tiene que ser `runvista_test` o `runvista_test_*`.
- No acepta parámetros. Con `?host=`, `pg` se conecta a otro servidor aunque la URL diga `localhost`.

**Antes de escribir** ([open-test-database.ts](../../apps/api/src/db/open-test-database.ts)): la base tiene que llevar en el servidor el comentario `runvista:disposable-test-database`. Un túnel hace que una base remota parezca local, pero no le agrega esa marca. Solo `pnpm test:integration` la pone, y únicamente si la base no tiene tablas ni otro comentario.

Los comandos de despliegue (`db:deploy`, `db:status`) no cambian: siguen usando `DATABASE_URL`.

## Auditoría de dependencias

`pnpm audit:deps` clasifica cada aviso de `pnpm audit`:

- **Alto o crítico sin excepción:** falla.
- **Aceptado por excepción:** se informa y no falla.
- **Moderado, bajo o informativo:** aparece como advertencia y no falla.

Un error de red, del servicio o de formato también falla: una auditoría incompleta no cuenta como satisfactoria. Lo mismo pasa si pnpm oculta avisos con `auditConfig`. Las dependencias de desarrollo se auditan siempre, aunque la configuración de pnpm tenga `production` u `only`.

### Excepciones

Están en [audit-exceptions.json](../../security/audit-exceptions.json). Cada una vale solo para la combinación exacta de aviso (GHSA), paquete, versión y severidad. Un aviso nuevo del mismo paquete, otra versión o una severidad mayor vuelven a fallar.

Para aceptar un aviso:

1. Comprobar que no es explotable en Runvista y que no hay una actualización compatible.
2. Documentarlo en el [registro de deuda técnica](../product/technical-debt.md), mencionando su GHSA.
3. Agregar la excepción con el motivo, la referencia y las condiciones de reevaluación. Todos los campos son obligatorios.

Si una excepción deja de usarse, el comando lo avisa para que se quite.
