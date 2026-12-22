# Bench del tema Liquid Glass — Fase 7

Informe de la medición del tema global sobre el ejecutable real de Tauri
(`StoryGraph-liquid-glass.exe`, release, 9.672.192 bytes), no en headless ni en
el navegador de desarrollo. Fecha: 2026-12-21.

## Equipo y método

- i5-8265U, Intel UHD 620, pantalla 1366×768 (área útil 1366×728), dpr 1,
  60 Hz; WebView2 158, Tauri 2, release.
- App lanzada con `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223`
  y `STORYGRAPH_STARTUP_LOG`. La ventana se trajo al frente y se hizo un clic
  real de ratón antes de medir (`focus-app.ps1` + `click-point.ps1`); en todas
  las celdas `document.hasFocus() === true` y `visibilityState === 'visible'`.
- Frame time con `requestAnimationFrame`, descartando el primer frame. Reposo:
  2 s sin interacción. Arrastre: 45 movimientos de ratón reales por CDP
  (`Input.dispatchMouseEvent`) sobre una tarjeta normal de la cuadrícula, con
  16 ms entre pasos (~2,3 s); cada repetición alterna el sentido. 3 repeticiones
  por celda, mediana.
- Escenario por página: en un mismo proceso del exe, cada celda siembra el
  proyecto con 6, 20 o 60 tarjetas (Start + tarjetas normales, sin conexiones),
  recarga la página, pulsa el botón *Fit View* de los controles para que todas
  quepan (con 60 tarjetas la escala es ~0,4) y espera a que los hosts del kit
  estén listos (`[data-glass-ready]`). Cada repetición mide primero 2 s de
  reposo y luego el arrastre; las repeticiones alternan el sentido del arrastre
  para repartir la deriva térmica.
- Contextos: se instrumenta `HTMLCanvasElement.prototype.getContext` antes de
  cargar la página para contar contextos nuevos por documento.
- Criterios orientativos acordados: 6 tarjetas ≥ 59/57 fps (reposo/arrastre),
  20 ≥ 58/55, 60 ≥ 55; arranque ≤ ~750 ms; cero `live`; un solo contexto WebGL2.

## Resultados (mediana de 3)

`fps` = frames / intervalo; `p95` = percentil 95 del frame time; `lentos` =
frames > 33,4 ms (dos frames perdidos a 60 Hz).

| modo | tema | tarjetas | reposo fps | p95 ms | lentos | arrastre fps | p95 ms | lentos |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| glass | oscuro | 6 | 60 | 17,1 | 0 | 60 | 17,0 | 0 |
| glass | oscuro | 20 | 60 | 17,1 | 0 | 59,5 | 17,0 | 0 |
| glass | oscuro | 60 | 60 | 17,1 | 0 | 54,2 | 33,0 | 1 |
| glass | claro | 6 | 60 | 17,0 | 0 | 60 | 17,0 | 0 |
| glass | claro | 20 | 60 | 17,0 | 0 | 59,5 | 17,0 | 0 |
| glass | claro | 60 | 60 | 17,0 | 0 | 54,1 | 33,0 | 0 |
| Rendimiento | oscuro | 6 | 60 | 16,8 | 0 | 57,3 | 17,0 | 0 |
| Rendimiento | oscuro | 20 | 60 | 16,8 | 0 | 58,5 | 16,8 | 0 |
| Rendimiento | oscuro | 60 | 33,6 | 33,4 | 13 | 31,7 | 50,0 | 15 |
| Rendimiento | claro | 6 | 60 | 16,8 | 0 | 60 | 16,8 | 0 |
| Rendimiento | claro | 20 | 60 | 16,8 | 0 | 55,0 | 33,4 | 3 |
| Rendimiento | claro | 60 | 32,7 | 50,0 | 13 | 30,8 | 50,0 | 15 |

Repeticiones individuales (fps):

- glass oscuro 60: reposo 60/60/59,5; arrastre 56,9/53,8/54,2.
- glass claro 60: reposo 60/60/59; arrastre 53,4/54,1/56,5.
- Rendimiento oscuro 60: reposo 37,8/33/33,6; arrastre 32,4/30/31,7.
- Rendimiento claro 60: reposo 36,8/32,7/30,8; arrastre 32,6/30,6/30,8.

Metadatos por celda:

| modo | hosts kit | hosts listos | canvas | contextos WebGL2 | prism-border / card-shine |
| --- | ---: | ---: | ---: | ---: | ---: |
| glass 6/20/60 | 12 / 26 / 66 | 11 / 25 / 65 | 12 / 26 / 66 | 1 / 1 / 1 | 0 / 0 |
| Rendimiento 6/20/60 | 0 | 0 | 0 | 0 | 1 / 5, 19, 59 |

El único host sin `data-glass-ready` es el `GlassTabs` de Tema de la toolbar:
el control segmentado no usa `GlassLayer` sino `GlassLens` (canvas 2D para la
lente) y conserva a propósito el fondo de la pista; `GlassLens` no marca el
host como listo. Los demás hosts (grupos de botones, composer y tarjetas) tienen
su canvas y comparten el único contexto WebGL2 del documento. No se pasa `live`
en ningún componente: `GlassCard` lo lleva explícitamente a `false` y
`GlassLayer` por defecto es `false`.

## Evaluación frente a los criterios

| criterio | medido | resultado |
| --- | --- | --- |
| 6 tarjetas ≥ 59/57 fps | glass 60/60 (oscuro y claro); Rendimiento 60/57,3–60 | cumple |
| 20 tarjetas ≥ 58/55 fps | glass 60/59,5; Rendimiento 60/55–58,5 | cumple |
| 60 tarjetas ≥ 55 fps | glass reposo 60, arrastre 54,1–54,2 (a ~1 fps del umbral, 0–1 frames > 33 ms); Rendimiento 31–33 | glass roza el umbral; Rendimiento no cumple |
| arranque ≤ ~750 ms | glass 1.070 ms; Rendimiento 1.019 ms; `main` 1.003 ms (mediana de 5) | no cumple: el suelo del shell es ~1.000 ms (ver abajo) |
| cero `live` | ninguna llamada pasa `live=true` | cumple |
| un solo contexto WebGL2 | 1 por documento en glass; 0 en Rendimiento | cumple |

## Arranque

`frontend_ready` (dos `requestAnimationFrame` tras montar React), 5 arranques
por modo, estado guardado con 4 tarjetas demo, perfil WebView2 caliente:

| modo | ejecuciones (ms) | mediana |
| --- | --- | ---: |
| glass | 1428, 1097, 1044, 1070, 1065 | **1070** (1.ª fría; mediana en caliente 1065) |
| Rendimiento | 981, 1021, 1004, 1019, 1024 | **1019** |

Desglose típico (glass, ejecución 4): `setup` 765 ms, `window_fit` 770 ms,
`page_load_finished` 920 ms, `frontend_ready` 1070 ms. El coste propio de la
app tras cargar la página es ~150–180 ms en glass y ~100–120 ms en Rendimiento;
el resto es el arranque del shell Tauri/WebView2 (~750 ms de `setup`), que no
cambia entre modos ni depende del kit.

Para separar el coste del tema del entorno, se compiló `main` (`c9b62bc`) en un
worktree temporal y se midió con el mismo script y estado en esta misma sesión
(`StoryGraph-main-ref.exe`, 5 arranques; exe temporal ya eliminado):

| build | ejecuciones (ms) | mediana |
| --- | --- | ---: |
| `main` (referencia) | 1477, 1028, 1003, 999, 963 | **1003** (1.ª fría; 999 en caliente) |

La línea base anotada de 618 ms se midió en otro momento del entorno y no se
reproduce aquí ni siquiera con `main`. Frente a `main`, Rendimiento añade ~16 ms
y glass ~67 ms al arranque; el resto (~1.000 ms) es el shell Tauri/WebView2 y
no depende del tema.

## Hallazgo y corrección: luz de puntero en las tarjetas

En la primera tanda de bench, glass con 60 tarjetas caía a 38–42 fps al
arrastrar. El perfilado con `Performance.getMetrics` mostró que cada
`pointermove` disparaba el motor del kit y redibujaba **todas** las vistas de
vidrio visibles (el motor actualiza la luz de puntero en cada movimiento), aunque
las tarjetas tuvieran `cursorLight: false` y no reaccionaran al puntero:
45 movimientos de ratón sobre el tablero costaban 2.910 ms de script y 3.165 ms
de tarea en el hilo principal; el arrastre gastaba ~850 ms de script.

Corrección mínima en el kit vendorizado:

- `GlassOptics.pointerLight?: boolean` y `GlassLayer` lo respeta (`pointerLight:
  o?.pointerLight ?? true`).
- `engine.ts`: un conjunto `pointerViews` con las vistas cuyo último lente
  depende del puntero (`cursorLight` o `pointerLight`); en un frame de sólo
  puntero (`relight`) únicamente se redibujan esas vistas.
- `CardNode`: `CARD_GLASS_OPTICS = { pointerLight: false }`; las tarjetas no
  responden al puntero (siguen sin inclinar luz ni brillo de pulsación, como ya
  hacían con `cursorLight: false` y `swell: false`).

Efecto medido en el mismo exe y estado (60 tarjetas, glass oscuro):

| métrica | antes | después |
| --- | ---: | ---: |
| script en 45 movimientos sobre el tablero | 2.910 ms | 153 ms |
| script durante el arrastre (45 pasos) | 857 ms | 238 ms |
| fps de arrastre (diagnóstico, 3 reps) | 54,5 / 59,4 / 59,4 | 59,5 / 60 / 59,4 |
| fps de arrastre en la tanda completa (mediana) | 38,1 (oscuro) / 42,2 (claro) | 54,2 / 54,1 |

La tanda completa posterior y la tabla de resultados de arriba son con la
corrección aplicada.

## Hallazgo: Rendimiento con 60 tarjetas

El modo Rendimiento es el CSS antiguo de `main`, sin kit ni canvas, pero con el
fondo animado y `backdrop-filter: blur(16px) saturate(160%)` en cada tarjeta.
Con 60 tarjetas cae a ~31–34 fps; con 6 y 20 llega a 60 en reposo. Diagnóstico
sobre el mismo estado de 60 tarjetas (Rendimiento oscuro):

| variante inyectada por CSS | reposo fps |
| --- | ---: |
| sin cambios | 24,2 |
| sin `backdrop-filter` en `.card-node` | 60 |
| sin ninguna animación (`animation: none`) | 60 |
| sin `filter` en los blobs (manteniendo animaciones) | 26,7 |
| sin `backdrop-filter` y sin animaciones | 60 (arrastre 58,5–60) |

El coste es el `backdrop-filter` de cada tarjeta sobre un fondo que se repinta
cada frame (gradiente animado + blobs), no el WebGL del kit. Como el requisito
de la fase es que Rendimiento sea visualmente idéntico a `main`, no se ha
tocado su CSS: se deja documentado. Si se quiere que Rendimiento sea de verdad
el modo rápido con muchas tarjetas, hace falta una decisión de producto (quitar
el blur de las tarjetas o congelar el fondo animado en Rendimiento), lo que
rompería esa identidad visual.

## Veredicto

- **Glass cumple de forma holgada con 6 y 20 tarjetas** en ambos temas (60 fps
  en reposo y ~59,5–60 al arrastrar) y con 60 tarjetas en reposo (60 fps). Con
  60 tarjetas el arrastre queda en ~54 fps (a ~1 fps del criterio de 55 y con
  0–1 frames > 33 ms de cada ~120–160).
- **Rendimiento no es más rápido que glass en esta máquina con 60 tarjetas**
  (~31–33 fps por el CSS heredado), así que la recomendación de cambiar a
  Rendimiento cuando glass no llegue a 55 no está respaldada por las mediciones.
  Mantener **glass como modo por defecto**; Rendimiento sigue siendo el aspecto
  antiguo y la caída automática cuando no hay WebGL2.
- El arranque queda dominado por el shell Tauri/WebView2 (~1.000 ms medidos
  también en `main`); frente a `main`, glass añade ~67 ms y Rendimiento ~16 ms.
  La cifra de 618 ms de la línea base no se reproduce en esta sesión.

## Reproducción

Scripts usados (temporales, fuera del repo):
`D:\Usuarios\Hp\AppData\Local\Temp\opencode\bench-startup.ps1`,
`bench-app.mjs`, `diag-perf.mjs`, `diag-script.mjs`, `diag-metrics.mjs`,
`focus-app.ps1`, `click-point.ps1`, `prep-startup.mjs`, `build-main-ref.ps1`.
El exe de prueba es
`D:\SteamLibrary\apps git\storygraph-builds\StoryGraph-liquid-glass.exe`.

---

# Anexo Fase 8 — Conectores

Medición de la Fase 8 (rama `feat/connectors`) sobre el ejecutable real de Tauri
recompilado (`StoryGraph-liquid-glass.exe`, release, 9.673.728 bytes), ventana
al frente y clic real. Fecha: 2026-12-21. Mismo equipo y método que la Fase 7;
3 repeticiones por celda, mediana.

## Método

- Tarjetas 6 / 20 / 60 (Start + tarjetas normales) con conexiones horizontales
  R→L y una arista dedicada `bench-elbow` que cruza dos filas (puertos opuestos
  y hacia delante) para medir el arrastre del codo con un segmento vertical
  visible: 5 / 17 / 55 aristas en total. En **curvo** no llevan codo; en **recto**
  todas llevan codo (patrón ±8…14 unidades de flujo) y la dedicada empieza en 0.
  *Fit View* en cada celda; zoom resultante 1,42 / 0,68 / 0,40.
- Reposo: 2 s de `requestAnimationFrame` descartando el primer frame.
- Arrastre de tarjeta: 45 pasos reales por CDP (16 ms entre pasos, ~40 px
  verticales con vaivén horizontal ±12 px) sobre una tarjeta normal de la
  cuadrícula; el desplazamiento se acotó para que a zoom 0,4 la tarjeta no
  salte de fila ni se suelte sobre otra tarjeta/conexión.
- Arrastre de codo: 20 pasos reales por CDP sobre el handle de `bench-elbow`
  (12 unidades de flujo en el eje del codo; ~4,8 px a zoom 0,4 y ~17 px a 1,42),
  con el estado local y la escritura en el store de la app. En las 8 celdas
  rectas con codo (glass y Rendimiento oscuro 6/20/60 y casos; el control claro
  60 sólo mide reposo y arrastre) las 24 filas de codo (3 por celda) tuvieron
  `changed=true` y ninguna se omitió; 0 filas omitidas en total (114 filas:
  45 reposo + 45 arrastre + 24 codo) y ningún modal abierto.
- Casos especiales: proyecto de 25 nodos (24 tarjetas visibles + 1 grupo
  plegado): cuadrícula de 20, pareja pegada (hueco ≈4 unidades de flujo),
  cápsula Start con arista vertical B→T y codo 8, grupo plegado con 2 tarjetas
  ocultas y arista resumen discontinua, zoom 0,341 (*Fit View* + 2 *Zoom Out*) y
  tarjeta «Origen resumen» seleccionada. 19 aristas rectas y 18 handles de codo:
  la arista resumen `summary:case-src->group-case-group` mide
  `stroke-dasharray: 4px, 6px`, es recta (`L`) y no tiene handle.
- Metadatos comprobados en todas las celdas: `modal=false`; 1 contexto WebGL2
  y 0 canvas en Rendimiento; glass 11/25/65 hosts listos de 12/26/66 (el
  `GlassTabs` de la toolbar no marca `data-glass-ready`, como en Fase 7),
  canvas 12/26/66, contextos 2D 47–48 / 86 / 199; casos glass 29/30 hosts, 30
  canvas y 111 contextos 2D. `hasFocus=true` y `visibilityState='visible'` en
  todas las celdas salvo el registro inicial de `glass/6/ortogonal`, tomado
  antes del primer evento real de ratón de esa celda (`hasFocus=false`; sus 3
  repeticiones midieron 60 fps y p95 16,8 ms).
- Nota de método: dos tandas previas del guion se descartaron por fallos del
  propio banco de pruebas (el codo de la fila superior quedaba tapado por la
  toolbar flotante y el clic abría Ajustes; un arrastre de 99 px soltaba la
  tarjeta sobre una conexión y abría el diálogo de insertar). Los datos de abajo
  son de la tanda corregida, sin modales ni omisiones.

## Resultados (mediana de 3)

`fps` = frames / intervalo; `p95` = percentil 95 del frame time; `lentos` =
frames > 33,4 ms.

| modo | tema | tarjetas | trazado | reposo fps | p95 ms | lentos | arrastre fps | p95 ms | lentos | codo fps | p95 ms | lentos |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| glass | oscuro | 6 | curvo | 60 | 17,0 | 0 | 60 | 17,0 | 0 | — | — | — |
| glass | oscuro | 6 | recto + codo | 60 | 16,8 | 0 | 60 | 16,8 | 0 | 60 | 16,8 | 0 |
| glass | oscuro | 20 | curvo | 60 | 17,0 | 0 | 60 | 17,0 | 0 | — | — | — |
| glass | oscuro | 20 | recto + codo | 60 | 17,0 | 0 | 60 | 17,0 | 0 | 60 | 17,0 | 0 |
| glass | oscuro | 60 | curvo | 60 | 16,8 | 0 | 60 | 16,8 | 0 | — | — | — |
| glass | oscuro | 60 | recto + codo | 60 | 16,8 | 0 | 60 | 16,8 | 0 | 60 | 16,8 | 0 |
| glass | claro | 60 | recto + codo | 60 | 16,8 | 0 | 60 | 16,8 | 0 | — | — | — |
| Rendimiento | oscuro | 6 | curvo | 60 | 16,8 | 0 | 60 | 16,8 | 0 | — | — | — |
| Rendimiento | oscuro | 6 | recto + codo | 60 | 16,8 | 0 | 60 | 16,8 | 0 | 60 | 16,8 | 0 |
| Rendimiento | oscuro | 20 | curvo | 60 | 16,8 | 0 | 60 | 16,8 | 0 | — | — | — |
| Rendimiento | oscuro | 20 | recto + codo | 60 | 16,8 | 0 | 60 | 16,8 | 0 | 60 | 16,8 | 0 |
| Rendimiento | oscuro | 60 | curvo | 48,8 | 33,4 | 6 | 44,6 | 33,4 | 4 | — | — | — |
| Rendimiento | oscuro | 60 | recto + codo | 48,7 | 33,4 | 6 | 43,6 | 33,4 | 6 | 46,6 | 33,4 | 4 |
| glass casos | oscuro | 25 | recto + codo | 60 | 17,0 | 0 | 60 | 17,0 | 0 | 60 | 17,0 | 0 |
| Rendimiento casos | oscuro | 25 | recto + codo | 60 | 16,8 | 0 | 60 | 16,8 | 0 | 60 | 16,8 | 0 |

Repeticiones individuales relevantes (fps):

- glass 60 curvo: reposo 60/60/60; arrastre 59,5/60/60.
- glass 60 recto: reposo 60/60/60; arrastre 59,5/60/60; codo 60/60/60.
- Rendimiento 60 curvo: reposo 50,3/48,4/48,8; arrastre 44,3/44,6/45,1.
- Rendimiento 60 recto: reposo 48,3/48,7/48,8; arrastre 43,1/43,6/43,9;
  codo 46,1/46,6/48,4.

## Lectura

- **Coste de los conectores despreciable:** en glass 6/20/60 (y claro 60) y
  Rendimiento 6/20, curvo, recto+codo y arrastre de codo quedan en 60 fps con
  p95 16,8–17 ms y 0 frames lentos. Con 60 tarjetas en Rendimiento, recto+codo
  no empeora frente a curvo (reposo 48,7 vs 48,8; arrastre 43,6 vs 44,6; codo
  46,6; diferencias ≤1 fps y p95 33,4 ms en ambos). El límite con 60 tarjetas
  en Rendimiento sigue siendo el mismo CSS heredado de `main` documentado en
  Fase 7 (`backdrop-filter` por tarjeta sobre el fondo animado), no el router
  de aristas ni el codo.
- **Diferencia absoluta con la Fase 7:** Rendimiento 60 dio 31–34 fps en la
  Fase 7 y 44–49 ahora con la misma hoja de estilos sin tocar; es variación del
  entorno/GPU entre sesiones. Dentro de esta tanda, glass 60 va a 60 fps sin
  frames lentos y Rendimiento 60 pierde frames (p95 33,4 ms, 4–6 lentos) tanto
  en curvo como en recto.
- **Casos especiales:** ambos modos a 60 fps con 25 nodos, zoom 0,341, tarjeta
  seleccionada, pareja pegada (offset reducido a la mitad del hueco), cápsula
  Start con codo vertical, grupo plegado con arista resumen discontinua y recta;
  19 aristas rectas, 18 handles (el resumen no tiene) y ningún modal abierto.
- **Decisión:** se mantiene el CSS de Rendimiento intacto para conservar la
  identidad visual de `main`; optimizarlo (quitar `backdrop-filter` de las
  tarjetas o congelar el fondo animado) queda pospuesto a una fase/rama aparte.

## Reproducción

Scripts temporales (fuera del repo):
`D:\Usuarios\Hp\AppData\Local\Temp\opencode\bench-phase8.mjs`,
`bench-phase8-raw.json`, `bench-phase8-log.txt`, `focus-app.ps1`,
`click-point.ps1`; exe `StoryGraph-liquid-glass.exe`.
