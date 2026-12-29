# Registro de deuda técnica

Última actualización: 2026-12-28.

Reúne los problemas conocidos que siguen abiertos, para decidir cuándo resolverlos. Ninguno de los que figuran acá está corregido por completo.

- **Parte 1, deuda pospuesta:** observaciones de las revisiones de confiabilidad y límites aceptados. No bloquean la integración.
- **Parte 2, hallazgos de estabilización:** hallazgos abiertos de la [auditoría](current-state-audit.md).

**Cómo leerlo**

- La severidad usa la escala de la auditoría y viene de la fuente original, salvo que diga "propuesta".
- La prioridad es siempre una propuesta. _Alta:_ antes de la próxima etapa. _Media:_ cuando se trabaje en esa zona. _Baja:_ solo si se cumple la condición indicada.
- **Reproducido** quiere decir que se provocó el problema. **Por lectura**, que se dedujo del código.
- Los informes de las revisiones no están en el repositorio. Acá se resume su evidencia.

## Resumen

| ID   | Tema                                              | Severidad         | Confirmación                   | Prioridad |
| ---- | ------------------------------------------------- | ----------------- | ------------------------------ | --------- |
| R-2  | El panel web rechaza claves desconocidas          | Media             | Reproducido                    | Media     |
| R-3  | Consultas colgadas frenan la recuperación         | Baja              | Reproducido                    | Baja      |
| R-4  | Conflictos en el `COMMIT` sin reintento inmediato | Informativa       | Reproducido                    | Baja      |
| O-1  | Refresco fallido después de reconectar            | Baja              | Reproducido                    | Media     |
| O-2  | Conexión muerta detectada tarde                   | Baja              | Por lectura                    | Baja      |
| O-4  | Falta avisar que los datos pueden estar viejos    | Informativa       | Reproducido                    | Baja      |
| O-6  | Posible pérdida de una actualización inicial      | Baja (propuesta)  | Por lectura                    | Baja      |
| P-1  | Publicaciones pendientes perdidas al reiniciar    | Baja (propuesta)  | Límite conocido del diseño     | Media     |
| P-2  | Se agota el período de recuperación               | Baja (propuesta)  | Límite conocido del diseño     | Media     |
| P-3  | Escrituras sin idempotencia extremo a extremo     | Media (propuesta) | Reproducido; mitigado en parte | Alta      |
| H-02 | Iframe promocional de Netlify en OBS              | Media             | Presente en el DOM; no se vio  | Media     |
| H-03 | Avisos de `effect` y `mysql2` por Prisma          | Media             | Abordado; 2 avisos aceptados   | Baja      |
| H-08 | Cuotas superables por concurrencia                | Baja              | Reproducido                    | Baja      |
| H-09 | Listado limitado a 50 partidas                    | Baja              | Reproducido                    | Baja      |
| H-12 | Documentación desactualizada                      | Baja              | Confirmado, en parte resuelto  | Media     |

## Parte 1. Deuda técnica pospuesta

### R-2. El panel web rechaza claves desconocidas

- **Descripción:** la web valida cada objeto y Poké Ball contra su propio catálogo. Un solo Pokémon con una clave desconocida invalida la lista completa.
- **Evidencia:** con 1 Pokémon afectado de 6 falló toda la lista. Al editar nivel o apodo, o al mover, la web mostró un error aunque la API había guardado.
- **Confirmación:** reproducido. Por lectura, también afecta al editor de overlays y a su vista previa.
- **Impacto:** no se puede gestionar el equipo desde la web. Hoy no hay claves retiradas. También puede pasarle a una pestaña vieja cuando el catálogo crece.
- **Severidad:** media. **Prioridad propuesta:** media.
- **Resolver cuando:** se vaya a retirar o renombrar una clave; en ese caso es un requisito previo.
- **Referencias:** [pokemon.api.ts](../../apps/web/src/runs/pokemon/pokemon.api.ts), [overlays](../architecture/overlays.md), [0008](../decisions/0008-objetos-equipados.md).

### R-3. Consultas colgadas frenan la recuperación

- **Descripción:** un reintento que ya empezó no tiene un plazo propio. Una consulta que no termina ocupa uno de los dos lugares de recuperación.
- **Evidencia:** con dos intentos que nunca respondían, otras dos partidas no se recuperaron en una hora simulada. Con la red congelada a mitad de una consulta, el intento seguía colgado a los 45 s.
- **Confirmación:** reproducido.
- **Impacto:** se demora la recuperación de todas las partidas pendientes. Un cierre con un reintento bloqueado termina forzado: tardó 10,7 s y salió con código 1.
- **Severidad:** baja. **Prioridad propuesta:** baja.
- **Resolver cuando:** aparezcan cierres forzados o recuperaciones que no terminan en los logs de producción.
- **Referencias:** [team-auto-publisher.ts](../../apps/api/src/modules/run-pokemon/team-auto-publisher.ts), [server.ts](../../apps/api/src/server.ts), [overlays](../architecture/overlays.md).

### R-4. Conflictos en el `COMMIT` sin reintento inmediato

- **Descripción:** un conflicto detectado al confirmar la transacción llega como `DriverAdapterError`, sin el código `P2034`. No se reconoce como conflicto y pasa directo a segundo plano.
- **Evidencia:** provocado con un trigger diferido en PostgreSQL. La publicación se recuperó en el primer reintento.
- **Confirmación:** reproducido.
- **Impacto:** OBS se actualiza alrededor de 1 s más tarde. No se pierde la publicación.
- **Severidad:** informativa. **Prioridad propuesta:** baja.
- **Resolver cuando:** esa demora se note con varias personas editando, o se modifique la clasificación de errores por otro motivo.
- **Referencias:** [published-team.ts](../../apps/api/src/modules/run-pokemon/published-team.ts), [team-auto-publisher.ts](../../apps/api/src/modules/run-pokemon/team-auto-publisher.ts).

### O-1. Refresco fallido después de reconectar

- **Descripción:** al volver el canal, la página pide los datos otra vez. Si esa carga falla, igual indica que está sincronizada y no reintenta.
- **Evidencia:** se cortó el canal, volvió y falló la carga de medallas. El aviso desapareció y no hubo otro intento hasta el siguiente evento.
- **Confirmación:** reproducido.
- **Impacto:** un miembro puede ver datos viejos sin saberlo. Es poco probable: el servidor consulta la base dos veces antes de confirmar la conexión.
- **Severidad:** baja. **Prioridad propuesta:** media.
- **Resolver cuando:** se trabaje en la sincronización entre miembros, o alguien informe datos viejos después de un corte.
- **Referencias:** [use-run-live-updates.ts](../../apps/web/src/runs/live/use-run-live-updates.ts), [RunBadgesPanel.tsx](../../apps/web/src/runs/badges/RunBadgesPanel.tsx), [RunPokemonPanel.tsx](../../apps/web/src/runs/pokemon/RunPokemonPanel.tsx), [colaboración](../architecture/collaboration.md).

### O-2. Conexión muerta detectada tarde

- **Descripción:** el heartbeat es un comentario SSE que el cliente no puede ver. Si la red muere sin cerrar la conexión, el estado sigue en "conectado" hasta que el navegador lo nota.
- **Evidencia:** lectura del código.
- **Confirmación:** por lectura; no se reprodujo.
- **Impacto:** un miembro puede ver datos viejos sin aviso durante un tiempo que no se midió.
- **Severidad:** baja. **Prioridad propuesta:** baja.
- **Resolver cuando:** se reproduzca, o el proxy de producción deje conexiones muertas sin cerrar.
- **Referencias:** [overlay-stream.ts](../../apps/api/src/modules/run-overlays/overlay-stream.ts), [use-run-live-updates.ts](../../apps/web/src/runs/live/use-run-live-updates.ts).

### O-4. Falta avisar que los datos pueden estar viejos

- **Descripción:** mientras el navegador reintenta por su cuenta, sin límite, la página solo dice "Reconectando...".
- **Evidencia:** en Chromium, con el servidor inalcanzable, `EventSource` reintentó durante unos 25 s sin cerrarse.
- **Confirmación:** reproducido en Chromium. No se probó en Firefox ni en Safari.
- **Impacto:** de comunicación: el aviso es cierto, pero no aclara que lo que se ve puede estar desactualizado.
- **Severidad:** informativa. **Prioridad propuesta:** baja.
- **Resolver cuando:** se trabaje en esos avisos, por ejemplo junto con O-1.
- **Referencias:** [RunLiveStatusNotice.tsx](../../apps/web/src/runs/live/RunLiveStatusNotice.tsx), [colaboración](../architecture/collaboration.md).

### O-6. Posible pérdida de una actualización inicial

- **Descripción:** la primera conexión no refresca los paneles, porque supone que recién cargaron. Un cambio hecho entre esa carga y la confirmación del canal podría no verse hasta el siguiente aviso.
- **Evidencia:** lectura del código, durante el trabajo sobre H-11. Se anotó sin identificador; O-6 se asignó después.
- **Confirmación:** por lectura; no se reprodujo.
- **Impacto:** un miembro podría ver un dato viejo al abrir la partida, hasta el próximo cambio, una reconexión o una recarga.
- **Severidad:** sin asignar en la fuente; propuesta: baja. **Prioridad propuesta:** baja.
- **Resolver cuando:** se reproduzca, o se modifique la carga inicial de la partida.
- **Referencias:** [use-run-live-updates.ts](../../apps/web/src/runs/live/use-run-live-updates.ts).

### P-1. Publicaciones pendientes perdidas al reiniciar

Identificador asignado en este registro.

- **Descripción:** los reintentos de publicación viven en la memoria de la API. Un reinicio los descarta.
- **Evidencia:** decisión de diseño documentada. Las pruebas confirman que el cierre cancela los pendientes y registra qué partidas afecta.
- **Confirmación:** límite conocido del diseño.
- **Impacto:** OBS conserva el equipo anterior hasta el próximo cambio. Requiere que la API se reinicie mientras una publicación está fallando. El cambio del usuario no se pierde.
- **Severidad:** sin asignar en la fuente; propuesta: baja. **Prioridad propuesta:** media.
- **Resolver cuando:** aparezca en los logs `Pending team publications discarded by the server shutdown`, o se necesite más de una instancia de la API. Una opción evaluada sin persistencia extra es comparar el equipo cuando OBS se conecta; el costo es que una consulta pública pasaría a escribir.
- **Referencias:** [team-auto-publisher.ts](../../apps/api/src/modules/run-pokemon/team-auto-publisher.ts), [overlays](../architecture/overlays.md), [0002](../decisions/0002-publicacion-automatica-equipo.md).

### P-2. Se agota el período de recuperación

Identificador asignado en este registro.

- **Descripción:** después de 8 reintentos, en unos dos minutos, la publicación se abandona.
- **Evidencia:** decisión de diseño documentada y cubierta por pruebas.
- **Confirmación:** límite conocido del diseño.
- **Impacto:** si la base falla durante más tiempo, OBS conserva el equipo anterior hasta el próximo cambio.
- **Severidad:** sin asignar en la fuente; propuesta: baja. **Prioridad propuesta:** media.
- **Resolver cuando:** aparezca en los logs `Team publication abandoned`. La opción mencionada en P-1 también cubriría este caso cuando OBS se reconecta.
- **Referencias:** [team-auto-publisher.ts](../../apps/api/src/modules/run-pokemon/team-auto-publisher.ts), [overlays](../architecture/overlays.md).

### P-3. Escrituras sin idempotencia extremo a extremo

Identificador asignado en este registro.

- **Estado:** **mitigada en parte** por B2.1, a la espera de integración. No está resuelta. Decisión y contrato en el [ADR 0012](../decisions/0012-identidad-de-escrituras.md).
- **Descripción:** cuando se pierde la respuesta de una escritura, la web bloquea repetirla y vuelve a consultar. Esa consulta puede responder antes de que la API termine de confirmar: muestra que el cambio no está, permite repetirlo y después se guardan los dos.
- **Evidencia:** reteniendo el `COMMIT`, repetir un alta sin `id` creó dos partidas y dos Pokémon. Con el mismo `id` queda uno solo.
- **Confirmación:** reproducido con PostgreSQL real ([run-write-identity.ts](../../apps/api/tests/run-write-identity.ts)).
- **Cubierto:** crear una partida y registrar un Pokémon desde la web, también si se recarga la página; repetir la aceptación de una invitación.
- **Sin cubrir:**
  - Clientes que no envían `id`.
  - Muertes, resurrecciones y evoluciones: hoy se hacen con `/move` y la edición. Sus guardas están decididas para el resto de B2.
  - Crear invitaciones, renovar enlaces de OBS y publicar a mano: aceptado.
  - Otras pestañas o dispositivos, descartar un alta en curso y repetir la de algo eliminado: aceptado.
  - Ediciones simples y medallas demoradas, que pueden pisar un cambio intermedio: aceptado.
  - Sin `sessionStorage`, una recarga pierde el alta pendiente. Las demás escrituras sin confirmar se siguen recordando solo mientras la partida está abierta.
- **Severidad:** propuesta: media. **Prioridad propuesta:** alta, hasta cerrar las transiciones.
- **Resolver cuando:** se implementen las transiciones de B2.
- **Referencias:** [pending-creates.ts](../../apps/web/src/runs/recovery/pending-creates.ts), [transport.ts](../../apps/web/src/runs/api/transport.ts), [use-save-review.ts](../../apps/web/src/runs/components/use-save-review.ts), [write-transaction.ts](../../apps/api/src/db/write-transaction.ts), [0009](../decisions/0009-candado-por-partida.md).

## Parte 2. Hallazgos pendientes de estabilización

El detalle y la evidencia original están en la sección 11 de la [auditoría](current-state-audit.md).

### H-02. Iframe promocional de Netlify en OBS

- **Descripción:** en producción, Netlify inyecta el iframe `nl-badge-frame` en `/obs/:token`.
- **Evidencia:** el elemento existe y sus estilos lo declaran visible. No se vio en las capturas de la auditoría ni en una comprobación posterior en OBS Studio.
- **Confirmación:** presente en el DOM; no se vio pintado.
- **Impacto:** hoy no se observa ninguno. Si llegara a verse, taparía parte de la transmisión y la severidad pasaría a alta.
- **Severidad:** media. **Prioridad propuesta:** media.
- **Resolver cuando:** el iframe se vea en OBS, cambie la CSP o cambie lo que inyecta Netlify. Se decidió no ocultarlo con CSS o JavaScript ni cambiar la CSP por este motivo.
- **Referencias:** [PublicObsOverlayPage.tsx](../../apps/web/src/pages/PublicObsOverlayPage.tsx), [auditoría](current-state-audit.md).

### H-03. Avisos de seguridad en dependencias

- **Descripción:** abordado para los riesgos relevantes identificados e integrado en `main` con el [PR 38](https://github.com/sebamoccagatta/runvista/pull/38) (`f7a1ce5`). De 11 avisos **siguen abiertos 2**, los dos altos y sin críticos.
- **Confirmación:** los avisos existen. Ninguno tiene una vía de explotación demostrada en Runvista, y la API compilada no carga estos paquetes.
- **Severidad:** media en la auditoría; los que quedan tienen impacto real bajo. **Prioridad propuesta:** baja.
- **Referencias:** [auditoría, tercer bloque](current-state-audit.md), [RV-SEC-09](../../SECURITY_AUDIT.md).

**Riesgos aceptados temporalmente**

| Paquete y aviso                      | Por qué se acepta                                                                                                          | Reconsiderar si                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `effect` 3.20.0, GHSA-7589-6fvf-x4pw | Prisma 7.10.1, la última 7.x estable, fija esa versión. Su configuración no usa `TemplateLiteral` ni recibe datos externos | Prisma publica una 7.x corregida, se migra a Prisma 8 o se usa `effect` en la API |
| `mysql2` 3.24.4, GHSA-f763-mv98-7rv9 | Prisma 7.10.1 fija esa versión. Solo se usa para conectarse a MySQL                                                        | Se usa MySQL, Prisma publica una 7.x corregida o se migra a Prisma 8              |

También hay que reconsiderarlos si aparece una vía de explotación aplicable. CI los acepta mediante [excepciones versionadas](../architecture/validation.md#auditoría-de-dependencias), limitadas a esa versión. No se fuerzan con overrides ni se cambia Prisma solo para eliminar estos avisos.

### H-08. Cuotas superables por concurrencia

- **Descripción:** las cuotas y el tope de colaboradores se contaban y después se insertaba, sin bloqueo. Desde B1.2 los topes por partida (Pokémon, overlays, colaboradores e invitaciones) se cuentan con el [candado](../decisions/0009-candado-por-partida.md) tomado y son exactos. **Queda** el de partidas por persona, que no tiene fila que bloquear.
- **Evidencia:** antes del candado, con solicitudes simultáneas se llegó a 28 partidas sobre 25 y a 13 colaboradores sobre 10.
- **Confirmación:** reproducido.
- **Impacto:** una persona supera su tope de partidas por poco. La decisión 0005 acepta ese desvío.
- **Severidad:** baja. **Prioridad propuesta:** baja.
- **Resolver cuando:** haya abuso.
- **Referencias:** [run.service.ts](../../apps/api/src/modules/runs/run.service.ts), [run-collaborator.service.ts](../../apps/api/src/modules/run-collaborators/run-collaborator.service.ts), [0005](../decisions/0005-limites-de-abuso-y-disponibilidad.md).

### H-09. Listado limitado a 50 partidas

- **Descripción:** el listado devuelve hasta 50 partidas, sin paginar ni avisar.
- **Evidencia:** con 60 partidas se devolvieron 50.
- **Confirmación:** reproducido.
- **Impacto:** las partidas con actividad más antigua no aparecen en el dashboard. El enlace directo funciona. Con 25 propias como máximo, requiere muchas colaboraciones.
- **Severidad:** baja. **Prioridad propuesta:** baja.
- **Resolver cuando:** una persona se acerque a 50 partidas, o se aumente la cuota de partidas propias.
- **Referencias:** [run.service.ts](../../apps/api/src/modules/runs/run.service.ts).

### H-12. Documentación desactualizada

- **Descripción:** el README, `apps/web/README.md`, `AGENTS.md` y `security-headers.md` no reflejan el estado actual.
- **Evidencia:** lista detallada en la auditoría.
- **Confirmación:** confirmado. El punto sobre `collaboration.md` ya se resolvió.
- **Impacto:** cuesta levantar el proyecto y entender qué existe.
- **Severidad:** baja. **Prioridad propuesta:** media.
- **Resolver cuando:** se sumen colaboradores o se cambie la forma de levantar el proyecto.
- **Referencias:** [auditoría](current-state-audit.md).

## Cerrados

Corregidos en la rama `chore/ci-database-validation`, integrada con el PR 39. H-04 se completó con la configuración de GitHub, verificada el 2026-12-27.

| ID   | Tema                                    | Resolución                                                                                                              |
| ---- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| H-04 | Integraciones y migraciones fuera de CI | Corren en cada PR a `main` y los [tres checks](../architecture/validation.md#checks-obligatorios) son obligatorios      |
| H-10 | Scripts que no exigen una base local    | Los 12 scripts comparten una [protección](../architecture/validation.md#protección-de-las-bases-reales) sin excepciones |
| H-13 | `format:check` falla en Windows         | `.gitattributes` fija LF para `*.css` y `*.html`                                                                        |

## Otros registros

La sección 12 de la [auditoría](current-state-audit.md) enumera deuda estructural que no se detalla acá, como los contratos duplicados, el estado en memoria y el bundle único.
