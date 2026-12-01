# Laboratorio 02 · Pruebas unitarias de PersonaService

Pruebas en `backend/src/persona/persona.service.spec.ts`. Usan Jest con un repositorio TypeORM simulado y no necesitan PostgreSQL: se ejecutaron con el contenedor detenido (`docker ps` vacío).

```
cd backend
npm test -- persona.service.spec.ts
npm run test:cov -- persona.service.spec.ts
```

## Ajuste del entorno (CJS / ESM)

NestJS 12 genera el proyecto en **ESM** y con **Vitest**. La guía pide Jest, así que se reemplazó Vitest por **Jest 30**:

- `@swc/jest` compila TypeScript, con decoradores y metadatos definidos en `.swcrc`. Se eligió en lugar de `ts-jest`, que da problemas con ESM y TypeScript 6.
- Jest se ejecuta con `node --experimental-vm-modules`, requisito de Jest para ESM.
- `moduleNameMapper` quita el `.js` de los imports relativos.
- La cobertura usa el proveedor `v8`.
- Las pruebas importan `jest`, `describe`, `it` y `expect` desde `@jest/globals`, como en la guía.

## Matriz de casos (C01–C10)

| Caso | Método | Escenario | Mock | Resultado esperado | Aserción principal |
|---|---|---|---|---|---|
| C01 | create | Registro correcto | `create` devuelve la entidad; `save` resuelve | Devuelve la persona creada | `create` y `save` llamados; retorno igual a la persona |
| C02 | create | Identificación duplicada | `save` rechaza con error PG `23505` | 409 Conflict | `rejects.toThrow(ConflictException)` con el mensaje de duplicado |
| C03 | findAll | Hay personas | `find` devuelve 2 personas | Lista con las 2 | `find` llamado con `order: { apellidos, nombres }` |
| C04 | findAll | No hay personas | `find` devuelve `[]` | Lista vacía | `toEqual([])` |
| C05 | findOne | UUID existente | `findOneBy` devuelve la persona | Devuelve la persona | `findOneBy({ id_persona })`; retorno igual a la persona |
| C06 | findOne | UUID inexistente | `findOneBy` devuelve `null` | 404 Not Found | `rejects.toThrow(NotFoundException)` |
| C07 | update | Cambia el teléfono | `findOneBy`, `merge` y `save` resuelven | Persona con el teléfono nuevo | `merge(persona, cambios)`; `telefono` = 0987654321 |
| C08 | update | UUID inexistente | `findOneBy` devuelve `null` | 404 sin guardar | `NotFoundException` y `save` no llamado |
| C09 | remove | Persona existente | `findOneBy` y `remove` resuelven | Mensaje de eliminación | `remove(persona)`; `{ mensaje: 'Persona … eliminada' }` |
| C10 | remove | Persona con usuario asociado | `remove` rechaza con error PG `23503` | 409 Conflict | `rejects.toThrow(ConflictException)` con el mensaje de FK |

Todos los casos siguen el patrón **AAA** (Arrange, Act, Assert). `beforeEach` crea mocks nuevos en cada caso para que un caso no afecte a otro.

## Cobertura de `persona.service.ts`

| Momento | % Stmts | % Branch | % Funcs | % Lines | Líneas sin cubrir |
|---|---|---|---|---|---|
| Inicial (C01, C06) | 59.64 | 75.00 | 42.85 | 59.64 | 14-25, 38-39, 44-45, 48-50, 53-56 |
| Final (C01–C10) | 92.98 | 85.71 | 100 | 92.98 | 17, 23-25 |

**Interpretación**

- **Cobertura inicial.** Solo se ejecutaban `create` y la rama de error de `findOne`. Quedaban sin probar `findAll`, `update`, `remove`, la rama exitosa de `findOne` y la función `conflicto`. Sentencias y líneas estaban por debajo de la meta del 80 %.
- **Cobertura final.** Supera la meta en sentencias (92.98 %) y en ramas (85.71 %). El 100 % de funciones indica que todos los métodos se ejecutan al menos una vez.
- **Lo que falta.** Las líneas 17 y 23-25 corresponden al camino de `conflicto` en que el error **no** viene de PostgreSQL (por ejemplo, se cae la conexión) y se relanza sin modificar. Ese camino no está en la matriz de 10 casos; para cubrirlo haría falta un caso adicional en que `save` rechace con un `Error` genérico.

## Detección de una regresión

1. **Estado inicial.** 10 de 10 pruebas aprobadas; `git diff -- src/persona/persona.service.ts` vacío.
2. **Defecto controlado.** Dentro de `if (!persona)` de `findOne()` se reemplazó la excepción por `return null as unknown as Persona;`.
3. **Resultado.** `Tests: 2 failed, 8 passed, 10 total`.
   - **C06 falló.** `findOne` ya no rechaza la Promise con `NotFoundException`: resuelve `null`.
   - **C08 también falló**, lo que responde a la pregunta de la guía. `update` reutiliza `findOne`: al recibir `null`, sigue adelante y llama a `merge` y `save` en lugar de detenerse con 404.
   - `remove` también depende de `findOne`. No falló ningún caso de `remove` porque la matriz no tiene uno de UUID inexistente para ese método; un defecto así pasaría inadvertido en esa ruta.
4. **Restauración.** Se repuso la línea original, `git diff` volvió a quedar vacío y Jest aprobó 10 de 10.

## Uso de asistente de IA

El análisis y la generación de casos se hicieron con un asistente de IA (Claude Code) en lugar de Codex, con un prompt equivalente al de la guía:

```
- Analiza backend/src/persona/persona.service.ts y su prueba actual (C01 y C06).
- Propón los casos C02, C03, C04, C05, C07, C08, C09 y C10 en una matriz: identificador,
  método, escenario, mock, resultado esperado y aserción principal.
- Incluye los errores de PostgreSQL que maneja la función conflicto (23505 y 23503)
  y los casos de UUID inexistente.
- Usa solo métodos que existan en el servicio y en el repositorio simulado; no inventes métodos.
- No modifiques archivos todavía.
```

**Respuesta obtenida.** La matriz de la sección anterior. El asistente también advirtió que `update` y `remove` dependen de `findOne`, de modo que un defecto en `findOne` afecta a más de un caso.

**Decisiones y correcciones (revisión crítica)**

1. **Mock con `merge`.** La guía enumera `create`, `save`, `find`, `findOneBy` y `remove`, pero el código real de `update` usa `repo.merge(...)`. Se agregó `merge` al mock; sin él, C07 fallaría por una función inexistente y no por un defecto del servicio.
2. **Jest en ESM.** Los imports de la guía (`'./entities/persona.entity'`) no resuelven en ESM. Se mantuvo la extensión `.js` y se configuró `moduleNameMapper`, en lugar de convertir el proyecto a CommonJS, que habría sido un cambio más invasivo.
3. **Tipado de los mocks.** La primera versión de C03 pasaba en Jest, pero `tsc` la rechazaba: el mock de `find` se declaró sin parámetros y el servicio lo llama con `{ order }`. Se corrigió la firma (`FindManyOptions<Persona>`). Una prueba que solo "pasa" no basta; también debe compilar.
4. **Copias de objetos.** El linter marcó el uso de spread sobre la clase `Persona`. El ejemplo se definió como objeto literal con `satisfies Persona`, de modo que mantiene el tipo y puede copiarse sin perder información.
