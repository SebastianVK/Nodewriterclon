# Tema Liquid Glass global — plan por fases y progreso

> Archivo de continuidad. Si se interrumpe la sesión, leer §1 (estado), §3 (fases) y §6 (cómo retomar).
> Última actualización: 2026-12-21

## 1. Estado actual

- **Fase actual:** Fase 8 — Conectores (completada en la rama `feat/connectors`; pendiente de aprobación para integrarla).
- **Última fase completada:** Fase 8 — Conectores (dos ejes Anclaje/Trazado, codo ajustable en recto, preview con el mismo router, resumen de grupo con el mismo router, Ajustes con Anclaje/Trazado y bench propio; ver §3 y §5).
- **Próxima fase:** ninguna planificada. Queda pendiente de decisión de producto una fase aparte (rama nueva) para optimizar Rendimiento con muchas tarjetas; no se toca ahora porque debe seguir visualmente idéntico a `main` (§2 y §5 de Fase 7).
- **Estado de arranque:** `mode` por defecto `'glass'`; si no hay WebGL2 se cae a `'performance'`.
- **Rama de trabajo:** `feat/connectors`, creada desde `feat/theme-global-glass` en `b7404c7` (el tema está completo y pusheado en `feat/theme-global-glass`).
  - La rama vieja `feat/theme-liquidglass` (intento con el kit sólo en tarjetas) queda como archivo; no se mergea.
  - La rama `feat/theme-glisse` está descartada (37 fps medidos).
  - La rama `feat/glass-bench` tiene el bench y su informe; no se mergea.
- **Base:** `main` = `c9b62bc` (PR #6 completo: Tauri + iconos/instaladores). `origin/main` = `c9b62bc`.
- **Modo por defecto objetivo:** Liquid glass (kit completo). **Modo Rendimiento:** vidrio CSS “Normal” actual.
- **Tema por defecto:** oscuro; variantes claro/oscuro con `data-theme` en `<html>`.
- **Correcciones (2026-12-21, misma rama `feat/connectors`):** botones nativos del kit sin estilo UA (reset en `@layer base` de `src/lg.css`) y handles de la tarjeta recién creada re-medidos al asentar el spawn (`useUpdateNodeInternals` en `src/CardNode.tsx`); ver §3 Fase 8 y §5 (`f026225`).
- **Estilo de conectores (2026-12-21, `92d1ee4` + `dd65197`):** en ambos modos la arista normal es una línea lisa con un pulso neón periódico de origen a destino (`sg-edge-pulse`, 3,6 s, ease-in-out, desfase estable por arista); el resumen de grupo sigue discontinuo. El selector de tema claro/oscuro vive sólo en Ajustes (la toolbar ya no lo muestra); ver §3 Fase 8 y §9.
- **Release local y GitHub Releases (2026-12-21, `78d8ba0`):** exe release recompilado con el pulso y el tema en Ajustes (`StoryGraph-liquid-glass.exe`, 9.674.752 bytes, 2026-12-21 19:59, versión 0.1.0; sin bench por petición). Workflow `.github/workflows/release.yml` (tag `v*` o `workflow_dispatch`) construye en `windows-latest` y publica la GitHub Release con MSI, NSIS y exe portable; `scripts/bump-version.mjs` sincroniza la versión en `package.json`, `package-lock.json`, `tauri.conf.json`, `Cargo.toml` y `Cargo.lock`; README actualizado.

## 2. Decisiones cerradas

- **Base:** mergear PR #6 (`feat/tauri-migration`) en `main` y ramificar desde ahí. `gh` no está instalado: el merge se hace con git local y push a `origin/main` (o desde la web de GitHub).
- **Estilo por defecto:** kit completo de https://liquidglass.onemorethink.dev (WebGL2 + UI SDK `@ui-sdk/core`, `@ui-sdk/react` `0.1.0-beta.13`) con variantes claro/oscuro.
- **Modo Rendimiento:** reutiliza el vidrio CSS “Normal” actual (backdrop-filter, fondo animado, `card-shine`), acotado a `[data-mode='performance']`. No se borra: se convierte en el tema ligero. Debe quedar visualmente idéntico a `main`; el bench de Fase 7 muestra que con 60 tarjetas su `backdrop-filter` + fondo animado rinde ~31–33 fps (ver informe); cualquier cambio de aspecto para acelerarlo queda pendiente de decisión de producto.
- **Selección de modo/tema:** todo en Ajustes (diálogo nuevo). La toolbar pierde el toggle “Normal / Liquid glass” y también el selector de tema claro/oscuro (`GlassTabs` en glass, `.seg` en Rendimiento): el tema se cambia sólo desde Ajustes en ambos modos. El estado viejo `style` se ignora y se arranca en `glass` cuando el tema esté completo (durante la transición se parte de `performance`).
- **Fondo en modo glass:** gradientes radiales estáticos + retícula (el snapshot del kit no ve `filter: blur`). Fondo animado sólo en Rendimiento.
- **Tarjetas:** `GlassCard`; se conservan el glow `--card-color` y el anillo de selección. Fuera `card-shine`/`--mx`/`--my` en glass.
- **Composer “Atrapa una idea”:** sólo se reestiliza; la interacción actual se mantiene (hover, Enter, Shift+Enter, Escape, cierre diferido de 1 s, borrador).
- **Spawn de tarjeta:** sitio fijo encima del composer (sin dispersión aleatoria). En glass: muelles JS del kit (`stepSpring`/`SPRINGS`) sobre `translate`/`scale`/opacidad. En Rendimiento: `sg-deal` + `sg-glow` actuales.
- **Animaciones:** muelles JS también en los nodos; el resto de gestos usa las animaciones nativas del kit.
- **Ajustes incluye Hilos:** en la fase del tema, fila temporal `Hilos` (Anclado / Prototipo) para no perder la preferencia al quitar el control de la toolbar. En la fase de conectores se sustituye por `Anclaje` (Flotante / Anclado) y `Trazado` (Curvo / Recto).
- **Conectores (Fase 8):** dos ejes independientes: `linkAnchor: 'anchored' | 'floating'` y `linkRoute: 'curved' | 'orthogonal'`; por defecto **Anclado + Curvo** y el trazado persistido que falte cae a `curved`. Migración `linkStyle: 'anclado' → anchored`, `'prototipo' → floating`. El codo (`Connection.elbow`, unidades de flujo respecto al centro por defecto, 0/ausente = centro) sólo existe en recto, sin fallback, con puertos opuestos y en conexiones manuales; handle en `EdgeLabelRenderer` visible en hover/selección, arrastre con estado local y escritura en el store al soltar (una entrada de historial, sin paso si no cambia). Si el destino queda detrás del lado de salida se cae a curvo (también en flotante con cajas solapadas). El resumen de grupo conserva el discontinuo, usa el mismo router y no hereda codo. En recto con puertos opuestos y hueco < 40 se reduce el `offset` a la mitad del hueco para no dibujar un escalón hacia atrás.
- **Rendimiento con muchas tarjetas (decisión):** el bench de Fase 8 confirma que el coste de los conectores es despreciable; la caída de Rendimiento con 60 tarjetas sigue siendo su CSS heredado de `main`. Optimizarlo (quitar `backdrop-filter` de tarjetas o congelar el fondo animado) rompería la identidad visual exigida, así que se pospone a una fase/rama aparte cuando se decida cambiar ese requisito.
- **Estilo de conectores (2026-12-21, ambos modos):** la arista normal es una línea lisa (sin `stroke-dasharray`) con un pulso neón (`path.sg-edge-pulse`, `pathLength=100`, guion 12/100, 3,6 s con `cubic-bezier(0.45, 0, 0.55, 1)` y fundido ease-in-out) que entra por el origen, recorre el trazado y sale por el destino; desfase determinista por id de arista (0–3,5 s) para no sincronizar todas; `prefers-reduced-motion` lo desactiva y deja la línea lisa. Se monta en glass y en Rendimiento para aristas no resumen (decisión de producto 2026-12-21). El resumen de grupo conserva el discontinuo (4/6) sin pulso en ambos modos. El CSS heredado de `main` (`7/9` + `edgeflow`) se sustituye por la línea lisa también en Rendimiento.
- **Reglas del kit a respetar:** un solo contexto WebGL2; `live` prohibido (fondo estático en glass); el snapshot no ve filtros CSS, sombras, `::before/::after`, gradientes cónicos, máscaras, rotación ni otros canvas; vidrio en controles y paneles planos para layout; `GlassDialog` no es scroll box; importar por ruta (`@/components/liquid-glass/glass-dialog`, etc.), no por `index.ts`.

## 3. Fases

Nueve fases (0–8). Se implementa **una fase por turno**, se actualiza este archivo, se compila y se **espera aprobación** antes de pasar a la siguiente.

| # | Fase | Estado |
|---|---|---|
| 0 | Base (merge PR #6 + rama + build) | Completada |
| 1 | Infraestructura del kit (Tailwind, alias, lg.css, kit completo) | Completada |
| 2 | Modos, tokens, fondo y Ajustes | Completada |
| 3 | Tarjetas (GlassCard, glow, spawn con muelle JS) | Completada |
| 4 | Toolbar y composer | Completada |
| 5 | Diálogos, menús, paleta y paneles | Completada |
| 6 | Limpieza (data-style, SVG #liquid, restos) | Completada |
| 7 | Bench y cierre del tema | Completada |
| 8 | Conectores (rama `feat/connectors`) | Completada |

### Fase 0 — Base

- Verificar árbol limpio (los untracked del usuario no se tocan: `.agents/skills/glisse/`, `Brainstorming Canvas.zip`, `bench-results.json`).
- Merge local de `feat/tauri-migration` en `main` (merge commit, sin fast-forward); push a `origin/main`. Confirmar que el merge es limpio.
- Crear `feat/theme-global-glass` desde `main`.
- Commitear este documento.
- `npm run build` y, si se puede, build Tauri.
- **Salida:** `main` con Tauri; rama nueva; build OK.
- Nota: `git push`/`git checkout` escriben a stderr y PowerShell devuelve exit code 1 aunque funcionen.
- **Resultado (2026-12-18):** el PR #6 ya estaba mergeado en GitHub como `99829fb` pero sin `e7fb3bd` (iconos/instaladores); se completó con un merge local `c9b62bc` y se pusheó a `origin/main`. Rama `feat/theme-global-glass` rebasada sobre `c9b62bc`. `npm run build` OK (722 kB JS / 58,6 kB CSS) y `npx tauri build --no-bundle` OK (2m 14s). `src-tauri/Cargo.toml` revertido tras el build.

### Fase 1 — Infraestructura del kit

- Tailwind v4: `tailwindcss` + `@tailwindcss/vite`; alias `@` → `src` en `vite.config.ts` y `tsconfig.app.json`; `src/lg.css` (`tailwindcss/theme.css` + `utilities.css`, sin preflight, `@custom-variant dark` atado a `[data-theme='dark']`); `components.json`.
- Instalar kit completo: `npx shadcn@4.24.1 add https://liquidglass.onemorethink.dev/r/liquid-glass.json` (añade deps `@ui-sdk/core@0.1.0-beta.13` y `@ui-sdk/react@0.1.0-beta.13`; puede crear `src/lib/utils.ts` y otros).
- Revisar qué ficheros añade; importar siempre por ruta.
- `npm run build`; comprobar peso del bundle. Sin cambio visual todavía.
- **Salida:** build OK; app idéntica a `main`; kit disponible en `src/components/liquid-glass/`.
- **Resultado (2026-12-18):** instalados 38 archivos del kit y `@ui-sdk/core`/`@ui-sdk/react` `0.1.0-beta.13`. Build OK: JS 722,28 kB (226,16 gzip), CSS 129,01 kB (22,22 gzip; +70 kB por las utilidades de Tailwind del kit). Sin cambio visual: ningún componente del kit se renderiza aún.
  - **Parche mínimo necesario:** `src/components/liquid-glass/glass-wave-renderer.ts` usaba una parameter property (`constructor(private canvas: …)`), prohibida por `erasableSyntaxOnly`; se convirtió en campo + asignación explícita. Es el único cambio al código del registro.
  - No se creó `src/lib/utils.ts` (el kit no lo usa); los imports son `@ui-sdk/react/*` y rutas relativas.

### Fase 2 — Modos, tokens, fondo y Ajustes

- Store: `theme` se queda; `mode: 'glass' | 'performance'` sustituye a `style`; durante la transición el valor inicial es `performance` (se invierte a `glass` en Fase 3). Ignorar `style` persistido. `setMode`.
- `<html data-mode="...">`; acotar el CSS de vidrio actual a `[data-mode='performance']`. `color-scheme` atado a `data-theme` (hoy fijo `light dark`).
- Tokens de color para paneles planos en ambos modos/temas.
- Fondo: glass = gradientes radiales estáticos (sustituyen a los blobs con `filter: blur(90px)`) + retícula; performance = fondo animado actual.
- Ajustes: botón/ engranaje que abre un diálogo (estructural; se viste con el kit en Fase 5) con Tema (Claro/Oscuro), Modo (Liquid glass / Rendimiento) e Hilos temporal (Anclado/Prototipo). Quitar el toggle Hilos de la toolbar.
- **Salida:** se puede alternar modo/tema y se ve el fondo correcto; performance conserva el aspecto actual.
- **Resultado (2026-12-18):** implementado y probado en navegador (dev server):
  - `DisplayMode = 'glass' | 'performance'` en `src/store.ts`; `mode` arranca en `performance`; `setMode`; se persiste `mode` y el `style` viejo se descarta en `merge` (probado: con `style:'liquid'` guardado, arranca en `performance` y sin errores).
  - `index.html` con `data-mode="performance"` inicial; `App` sincroniza `data-theme`/`data-mode`; `color-scheme` ahora es `light`/`dark` según `data-theme`.
  - `index.css`: tokens de paneles planos bajo `[data-mode='glass']` (claro y oscuro) y `--g-*` neutralizados (degradado transparente, borde `--rule`, brillo transparente) para que las superficies antiguas no aporten vidrio en glass.
  - Fondo: nueva capa `.bg-radials` (radiales estáticos con `--b1/--b2/--b3` + lineal `--bg1/2/3`) visible sólo en glass; en glass se ocultan `.bg-gradient` y los `.blob` animados. Rendimiento conserva el fondo animado actual.
  - En glass se apaga `backdrop-filter` en superficies antiguas y se ocultan `.card-shine` y `.prism-border`. `card-node` en glass queda plano (transitorio hasta Fase 3).
  - Toolbar: fuera el toggle "Normal / Liquid glass" y el bloque Hilos; nuevo botón engranaje **Ajustes** al final.
  - `SettingsModal` estructural (clases `modal` actuales + `.settings-*`): Tema, Modo y Hilos temporal (Anclado/Prototipo) con `.seg`, hint, cierre con X/Listo/overlay/Escape; añadido a `modalOpen` para bloquear atajos.
  - Verificado: performance oscuro idéntico; Ajustes abre y cambia tema y modo; glass claro/oscuro con fondo estático y superficies planas; `localStorage` guarda `mode` (sin `style`). Build OK: JS 724,90 kB (226,79 gzip), CSS 131,04 kB (22,61 gzip).

### Fase 3 — Tarjetas

- `CardNode` con `GlassCard` (clear) en modo glass; glow `--card-color` como overlay hijo; anillo de selección; sin `bg`/border/shadow/`backdrop-filter` propios en glass.
- Handles t/r/b/l siguen siendo clicables (hijos del host; canvas `pointer-events: none`).
- `card-shine` + `--mx/--my` sólo en Rendimiento.
- Spawn: `createIdea` coloca en x del composer sin sorteo; en glass animación con `stepSpring`/`SPRINGS` sobre `translate`/`scale`/opacidad del host (rAF que se detiene solo, respeta reduced-motion); en Rendimiento `sg-deal` + `sg-glow`. Eliminar el `updateNodeInternals` a 950 ms.
- Invertir el default a `glass`. `live` desactivado.
- **Salida:** tarjetas glass en claro/oscuro, arrastre y creación OK en ambos modos; build y prueba rápida de FPS con 6 tarjetas.
- **Resultado (2026-12-18):** implementado y probado en navegador (dev server) con 6 tarjetas (Start + 5):
  - `CardNode`: en glass la tarjeta es `GlassCard` clear (`live={false}`) dentro de `.card-spawn`; glow inferior con `--card-color` como capa hija `.card-glow` (`box-shadow: var(--card-inset)`); anillo de selección como capa hija `.card-ring` (borde accent 2 px + halo 3 px); host transparente/sin borde/sombra ni backdrop en cuanto el kit pinta (`[data-glass-ready]`), `overflow: visible` para el canvas/sombra del kit; `color-mix` del glow intacto. La tarjeta Start sigue siendo la píldora verde plana en ambos modos.
  - Rendimiento conserva la rama original: `.card-node` con `selected`/`dimmed`/`fresh`, `.card-shine` y `onPointerMove` con `--mx/--my`; CSS `[data-mode='performance'] .card-node.fresh` con `sg-deal`/`sg-glow`; en glass no se renderiza `.card-shine` ni se añade `.fresh`.
  - Spawn: `createIdea` fija `x = origin.x`, `y = origin.y - 220` (sin sorteo) y guarda `dx`/`dy`. En glass `CardNode` corre tres muelles por frame con `stepSpring`: `SPRINGS.slide` (posición 220→0, con pequeño rebote), `SPRINGS.press` (escala 0.45→1, rebote ~1.035), `SPRINGS.budIn` (opacidad 0→1) sobre `translate`/`scale`/`opacity` de `.card-spawn`; el rAF se detiene al asentar y limpia estilos; respeta `prefers-reduced-motion`. Corregido un cortocircuito inicial con `||` que sólo avanzaba un muelle por frame. Eliminados `useUpdateNodeInternals` y su timeout de 950 ms.
  - Default invertido a `glass` en `src/store.ts` e `index.html`; `App` llama a `getGlassEngine()` al entrar en glass y cae a `performance` si devuelve null (sin WebGL2).
  - Verificado: glass oscuro y claro con 5 hosts listos y 5 canvas; selección con anillo; spawn en glass con muestreo de estilos (translate 0px 220px→0, escala 0.45→1.035→1, opacidad 0→1, 33 frames a ~30 fps del navegador de pruebas; estimado ~0,6 s a 60 fps); Rendimiento con blur/`card-shine`/`sg-deal`+`sg-glow` y `--dx: 0px; --dy: 220px`; cambio glass↔performance en caliente; consola sin errores. Sin bench formal de FPS en exe (queda para Fase 7).
  - Build OK: JS 838,70 kB (268,61 gzip; +113,8 kB por importar el motor del kit vía CardNode, aviso de chunk >500 kB), CSS 131,46 kB (22,69 gzip). Lint sin errores (sólo avisos del kit/App preexistentes).

### Fase 4 — Toolbar y composer

- Toolbar: `GlassButton`/`GlassButtonGroup` para acciones; Claro/Oscuro con `GlassTabs`; botón de Ajustes; sin control Hilos (vive en Ajustes). (Histórico: el tema se movió a Ajustes en Fase 8, `dd65197`.)
- Composer: misma interacción; superficie de vidrio del kit (pill expandible) con el tempo del kit; en Rendimiento se conserva el CSS actual (incluido `prism-border`).
- **Salida:** todas las acciones de la toolbar funcionan; composer idéntico en comportamiento; build.
- **Resultado (2026-12-18):** implementado y probado en navegador (dev, viewport 812×582, 8–10 tarjetas):
  - Toolbar glass: `.toolbar` queda transparente (`.toolbar-glass`) y cada bloque es un `GlassButtonGroup` clear del kit con su propio cuerpo de vidrio: Proyecto (Volver), Lienzo (Buscar + separador + Tarjeta, Grupo con contador, Codex, Grafo, Vista previa), Historial (Deshacer/Rehacer con `disabled`), Utilidades (Papelera con badge, Ayuda, Ajustes); Claro/Oscuro es un `GlassTabs` (valor = `theme`; al cambiar llama a `toggleTheme`). El nombre del proyecto sigue siendo editable fuera de los grupos; avisos `loopWarn`/`notice` se mantienen. Sin control Hilos. (Histórico: el `GlassTabs` de tema se retiró de la toolbar en Fase 8, `dd65197`; ahora sólo está en Ajustes.)
  - Rendimiento conserva el JSX/CSS original completo (botones `.btn`, `.seg`, sin hosts ni glass del kit); la rama glass se elige con `mode === 'glass'` en `Board`.
  - Composer: en glass `.composer-inner` es host (`data-glass-host`) con `GlassLayer material="clear" tint={0.62} blur={4} swell={false} pull={false}` como primer hijo; `prism-border` se oculta por CSS; se quita la sombra CSS del wrapper; `.composer-inner` pasa a `inset: 0`, `border-radius: 18px`, `overflow: visible`. Misma interacción (hover/expansión, Enter, Shift+Enter, Escape, cierre diferido, borrador, clic fuera).
  - Verificado: glass oscuro/claro; 4 grupos glass listos + `GlassTabs` (la lente del kit viaja al cambiar de tema y el canvas se limpia al asentar); cambiar Tema desde la toolbar actualiza `data-theme` y persiste; Buscar abre la paleta y Esc la cierra; Tarjeta crea tarjeta (9→10); Papelera, Vista previa, Codex y Ayuda abren sus modales; composer expande 280×56→520×150 y el canvas del kit pasa de 296×115 a 536×284; Enter crea la tarjeta fija encima del composer y vuelve a idle; al volver a Rendimiento toolbar/composer quedan con la estructura antigua (12 `.btn`, `.seg`, prism visible, sombra e inset 2 px) y 0 canvas; consola sin errores.
  - Nota de rendimiento (para Fase 7): en la prueba se llega a 14 hosts/canvas con 10 tarjetas (4 grupos + lente de tabs + composer + 8 tarjetas glass no-Start); sin medir FPS todavía.
  - Build OK: JS 917,35 kB (296,64 gzip; +78,65 kB por GlassTabs/SegmentedControl/GlassLens/Toolbar de UI SDK), CSS 131,91 kB (22,76 gzip). Lint sin errores (solo avisos preexistentes).

### Fase 5 — Diálogos, menús, paleta y paneles

- Confirmaciones (borrar conexiones, soltar tarjeta, descartar, etc.) con `GlassDialog` (modal/alert según corresponda; `createConfirm` donde aplique).
- Editor de tarjeta, vista previa de export, ayuda, Codex, papelera, vista grafo: decidir `GlassDialog` vs panel plano según la guía; contenido largo con hijo `min-h-0 overflow-y-auto`; el panel no es scroll box.
- Menú contextual con `GlassMenu`; paleta con `GlassDialog` + input del kit.
- Página de proyectos, laterales y overlay de grafo: paneles planos con tokens.
- Ajustes: vestir con el kit (`GlassTabs` para Tema, Modo e Hilos).
- **Salida:** foco/teclado/Esc/click fuera/formularios correctos; build; prueba con 6 tarjetas.
- **Resultado (2026-12-18):** implementado y verificado en navegador (dev, 812×582, glass oscuro/claro y Rendimiento):
  - `src/glass-dialogs.tsx` (nuevo): host imperativo `GlassDialogs` con store a nivel de módulo (`publish`/`useSyncExternalStore`), montado en `App` junto a `<Shell />`. `confirmAction({title,description,plain,confirmLabel,cancelLabel,onConfirm})` y `promptAction({title,label,initialValue,placeholder,confirmLabel,plain,onSubmit})`: en glass publican el pendiente y montan `ConfirmDialog` (`GlassDialog alert`, `GlassDialogClose` quiet/solid) o `PromptDialog` (`GlassInput` + acciones); fuera de glass llaman síncronamente a `window.confirm(options.plain ?? options.title)` / `window.prompt(options.plain ?? options.title, options.initialValue)`. `GlassModal` envuelve `GlassDialog` + `GlassDialogContent` (`.glass-dialog-pane`) con cabecera `.glass-dialog-head`, cuerpo `.glass-dialog-body` (scrolleable en hijo, nunca el panel) y `.glass-dialog-actions`; cierre con X/overlay/Escape.
  - Migrados en glass (rama Rendimiento con el JSX/CSS original intacto): `ConfirmCardDropModal`, `ConfirmDeleteConnectionsModal`, `ProjectsPage` (confirmar borrado y diálogo `glass-dialog-structured` de importar JSON/ZIP), `CardEditor` (layout extraído a variables para no duplicarlo; focus mode de pantalla completa; `promptAction` para URL de imagen), `RevisionsModal`, `CodexModal`, `TrashPanel`, `SearchPalette` (`GlassInput` con `autoFocus`/clear), `ExportModal` (`GlassTabs`), `HelpModal`, `SettingsModal` (`GlassTabs` Tema/Modo/Hilos) y menú contextual de `Board`: `GlassMenu` controlado (`open={ctx !== null}`), `GlassMenuTrigger` invisible `.ctx-glass-anchor` de 4×4 px posicionado en `(ctx.x, ctx.y)`, `GlassMenuItem`/`GlassMenuSeparator`; `promptAction` al renombrar grupo y `confirmAction` al eliminarlo. Paneles planos con tokens (GraphView, ProjectsPage, laterales).
  - Ajustes de integración: `.ctx-glass-anchor` con caja 4×4 px (el motor `measure()` del kit rechaza triggers < 2 px y no pinta el vidrio); en `App.css` `[data-mode='glass'] .outline-none:focus-visible { outline: none; }` y `[data-mode='glass'] [data-slot='input'] { border: 0; background: transparent; }` (sin preflight de Tailwind, el outline global de `index.css` y el borde nativo del input del kit se colaban); el trigger cerrado usa `inert` en lugar de `aria-hidden` para que el retorno de foco del menú no dispare el aviso de foco oculto.
  - Verificado en glass oscuro y claro: Ajustes (tabs, radios, cierre con Listo/Escape/X/overlay), Ayuda (scroll), Codex (layout fijo, scroll, alerta glass al eliminar), Papelera (vacía con "Vaciar" deshabilitado, restaurar, borrar para siempre con alerta Cancelar/Borrar, vaciar con alerta de 2 elementos), Exportar (pestañas Vista previa/Secuencia/Exportar), Paleta (Ctrl+K, autofocus, filtro, tags, limpiar, Enter salta a la tarjeta y cierra, Escape), menú contextual de tarjeta/grupo/arista (avatar y swatches, color aplicado, Eliminar conexión con alerta glass, renombrar grupo con `PromptDialog`, eliminar grupo con alerta), cierre por Escape y por clic fuera, editor de tarjeta (layout, scroll, modo concentración, Ctrl+Enter guarda, URL de imagen con `PromptDialog`), Revisiones (alerta de restaurar), Proyectos (crear, renombrar en línea, eliminar con alerta glass, importar JSON con diálogo glass y proyecto creado), Grafo (panel plano). Cambio en caliente glass↔Rendimiento: en Rendimiento vuelven `.modal`/`.modal-overlay`/`.ctx-menu`/`.seg`/`.palette-input` originales y `confirmAction`/`promptAction` abren los diálogos nativos (`window.confirm` en Codex y `window.prompt` de URL de imagen comprobados); en glass, 23 hosts del kit y sin restos de markup viejo. Consola sin errores (sólo el warning de atribución de React Flow; un error d3-drag observado fue de un `MouseEvent` sintético de la prueba sin `view`, no de la app). Estado del navegador de pruebas restaurado a `localStorage.clear()` + reload (glass oscuro, demo).
  - Build OK: JS 1.079,16 kB (351,65 gzip; +161,8 kB por los componentes del kit de diálogos/menús/inputs), CSS 137,63 kB (23,59 gzip). Lint sin errores (avisos preexistentes del kit/App y `only-export-components` en `glass-dialogs.tsx`).

### Fase 6 — Limpieza

- Borrar `[data-style='liquid']`, SVG `#liquid`/`.liquid-filter`, sección liquid de `App.css` (aprox. 2463–2566), `style`/`setStyle`/toggle viejo, `card-shine` en glass.
- Asegurar que todo el CSS de Rendimiento queda acotado a `[data-mode='performance']` y sin reglas muertas.
- No se trae `theme-liquidglass.css` ni nada de glisse.
- Actualizar `docs/glass-bench-report.md` (está en `feat/glass-bench`) y el §9 del plan de migración si hace falta.
- **Salida:** grep sin `data-style`, `#liquid` ni restos; build OK.
- **Resultado (2026-12-18):**
  - Eliminados `[data-style='liquid']` de `src/index.css`, el `<svg className="liquid-filter">`/`<filter id="liquid">` de `src/App.tsx` y toda la sección liquid (`.liquid-filter`, `[data-style='liquid']`, rim light, radios, `prism-border` roto) de `src/App.css`.
  - `src/IdeaComposer.tsx`: `prism-border` sólo se renderiza en Rendimiento (`{!glass && ...}`); en glass no se monta. `CardNode` ya sólo montaba `card-shine` en Rendimiento. Se elimina la regla `[data-mode='glass'] .card-shine, .prism-border { display: none }`, que ya no tapaba nada.
  - CSS muerto fuera: `.seg-wrap`, `.seg-label` y el selector `.codex-entry-dot`; formato de `.card-type`. `style`/`setStyle` ya no existen en el store (sólo queda el descarte de `style` persistido viejo en `merge`). `data-style`, `#liquid` y `liquid-filter` no aparecen en `src/` ni en `index.html`.
  - Rendimiento conserva su CSS como base y en glass todo efecto de vidrio/animación queda neutralizado o ni se renderiza (fondo estático `bg-radials`, `backdrop-filter: none` en superficies viejas, sin `card-shine`/`prism-border`, `sg-deal`/`sg-glow` sólo bajo `[data-mode='performance']`); el vidrio del kit vive en componentes y ajustes `[data-mode='glass']`/`[data-glass-host]`. `docs/glass-bench-report.md` no existe en esta rama (está en `feat/glass-bench`); se actualiza en Fase 7.
  - Verificado en navegador (dev, 812×582): glass oscuro con demo (`data-style` ausente, 0 `.prism-border`, 0 `.card-shine`, 0 `.liquid-filter`/`#liquid`, 9 hosts del kit y 9 canvas, composer activo con `GlassLayer` y sin `prism-border`); cambio a Rendimiento desde Ajustes (1 `prism-border` visible, 2 `card-shine`, `backdrop-filter: blur(24px) saturate(1.7)` en toolbar, 0 canvas) y vuelta a glass; consola sin errores (sólo warning de atribución de React Flow). `localStorage.clear()` + reload al final (glass oscuro, demo). Servidor dev detenido.
  - Build OK: JS 1.078,71 kB (351,46 gzip), CSS 134,66 kB (23,08 gzip). Lint sin errores (sólo avisos preexistentes del kit/App).

### Fase 7 — Bench y cierre del tema

- Compilar exe: `npx tauri build --no-bundle` (~1–1,5 min), revertir `src-tauri/Cargo.toml` (añade `features = []`), copiar `src-tauri/target/release/storygraph.exe` a `D:\SteamLibrary\apps git\storygraph-builds` (nombre nuevo, p. ej. `StoryGraph-liquid-glass.exe`).
- Medir con CDP + clic real (ventana al frente): 6/20/60 tarjetas × reposo/arrastre × glass/performance × oscuro/claro. Arranque `frontend_ready`.
- Criterios orientativos: 6 tarjetas ≥ 59/57 fps; 20 ≥ 58/55; 60 ≥ 55 (si no, documentar y recomendar Rendimiento); arranque ≤ ~750 ms; cero `live`; un solo contexto WebGL2.
- Corregir lo que salga; actualizar informe con números medidos (no estimados).
- **Salida:** informe final y exe de prueba.
- **Resultado (2026-12-21):**
  - Exe release con `npx tauri build --no-bundle` (9.672.192 bytes, `StoryGraph-liquid-glass.exe`; `src-tauri/Cargo.toml` revertido).
  - Bench real por CDP con ventana al frente y clic real (3 repeticiones por celda, 6/20/60 tarjetas × reposo/arrastre × glass/performance × oscuro/claro) en `docs/theme-glass-bench.md`. Resumen de medianas: glass oscuro/claro 6 y 20 tarjetas 60 fps reposo y 59,5–60 arrastre; glass 60 tarjetas 60 reposo y ~54 arrastre (0–1 frames > 33 ms); Rendimiento 6 y 20 tarjetas 55–60 fps, 60 tarjetas ~31–33 fps (reposo y arrastre) por el `backdrop-filter` de cada tarjeta sobre el fondo animado heredado de `main` (diagnóstico: quitarlo o quitar animaciones da 60 fps). Un solo contexto WebGL2 en glass (0 en Rendimiento), cero `live`; hosts/canvas 12/26/66 en glass con 6/20/60 tarjetas.
  - **Optimización del kit:** el motor redibujaba todas las vistas visibles en cada `pointermove` (45 movimientos sobre el tablero costaban 2.910 ms de script y 3.165 ms de tarea con 60 tarjetas glass). Se añadió `GlassOptics.pointerLight`, `GlassLayer` lo respeta, `engine.ts` mantiene `pointerViews` (sólo vistas cuyo lente depende del puntero) y `CardNode` pasa `CARD_GLASS_OPTICS = { pointerLight: false }`; el script bajó a 153 ms, el arrastre de 45 pasos de 857 a 238 ms y el arrastre con 60 tarjetas subió de 38–42 a ~54 fps.
  - Arranque `frontend_ready` (mediana de 5): glass 1.070 ms, Rendimiento 1.019 ms; el desglose muestra ~710–800 ms de `setup` del shell Tauri/WebView2 y ~50 ms de diferencia del kit. La línea base de 618 ms no se reproduce en esta sesión; se midió también `main` en el mismo entorno con `StoryGraph-main-ref.exe` (ver informe).
  - Build OK: JS 1.078,86 kB (351,52 gzip), CSS 134,66 kB (23,08 gzip). Lint sin errores (sólo avisos preexistentes del kit/App).
  - Recomendación: mantener glass como modo por defecto; Rendimiento sigue siendo el aspecto antiguo y la caída sin WebGL2, pero en esta iGPU no es más rápido con 60 tarjetas.

### Fase 8 — Conectores (rama nueva `feat/connectors`, después del tema)

Ver §9 para la especificación. Resumen: dos ejes (`linkAnchor`, `linkRoute`), `getSmoothStepPath`, fallback a curvo en conexiones hacia atrás, codo ajustable con `centerX`/`centerY` y `EdgeLabelRenderer`, Ajustes con Anclaje/Trazado, bench propio.
- **Resultado (2026-12-21):**
  - Store y tipos: `linkAnchor: 'anchored' | 'floating'` y `linkRoute: 'curved' | 'orthogonal'` (por defecto Anclado + Curvo), `setLinkAnchor`/`setLinkRoute`, `Connection.elbow?` y `setConnectionElbow` (redondea, `0 → undefined`, no toca historial si no cambia). `merge` migra `linkStyle` viejo (`anclado → anchored`, `prototipo → floating`), descarta `linkStyle` y valida ambos ejes; si falta `linkRoute` queda `curved`.
  - `ThreadEdge.tsx`: anclado+curvo usa `BezierEdge`; flotante+curvo, Q del prototipo; anclado+recto, `getSmoothStepPath` con los handles guardados; flotante+recto elige lados por eje dominante y usa `getSmoothStepPath`. Si el destino queda detrás del lado de salida (o las cajas flotantes se solapan), cae a curvo. En recto con puertos opuestos y hueco < 40 el `offset` se limita a la mitad del hueco (sin escalón hacia atrás); `borderRadius` 8; `centerX`/`centerY` = centro por defecto + `elbow`.
  - Codo: handle sólo en recto, sin fallback, puertos opuestos (L↔R, T↔B) y fuera de resumen/lazos, renderizado en `EdgeLabelRenderer` (`--elbow-x/y/scale`), visible en hover/selección/`focus-visible`; arrastre con captura de puntero, `stopPropagation`, estado local y escritura en el store al soltar; se cancela con `pointercancel`. La vista previa (`PrototypeConnectionLine`) usa el mismo router en los dos trazados. El resumen de grupo conserva el discontinuo, usa el mismo router y no hereda codo (`elbow: 0` forzado en `buildBoardEdges`); `onConnect`/`defaultEdgeOptions` fijan `data: { elbow: 0, summary: false }`.
  - Ajustes: Anclaje (Flotante / Anclado) y Trazado (Curvo / Recto) con dos `GlassTabs` en glass y `.seg` en Rendimiento; la toolbar no lleva control de hilos.
  - Verificado en navegador (dev, CDP/Edge): arrastre de codo, no-op/undo/redo e historial, las 4 combinaciones, fallbacks, previews, resumen discontinuo sin codo, Ajustes en glass y Rendimiento, migración de `linkStyle` viejo y capturas claro/oscuro.
  - Exe release recompilado con `npx tauri build --no-bundle` (`StoryGraph-liquid-glass.exe`, 9.673.728 bytes; `src-tauri/Cargo.toml` revertido) y bench real en `docs/theme-glass-bench.md` (anexo Fase 8; 3 repeticiones, mediana): glass oscuro 6/20/60 curvo y recto+codo a 60 fps en reposo, arrastre de tarjeta y arrastre de codo (p95 16,8–17,0 ms, 0 frames lentos); glass claro 60 recto 60 fps reposo/arrastre; Rendimiento 6/20 a 60 fps; Rendimiento 60 curvo 48,8 reposo / 44,6 arrastre y recto+codo 48,7 / 43,6 / 46,6 con p95 33,4 ms y 4–6 frames lentos; casos especiales (25 nodos, grupo plegado, pareja pegada, Start vertical, zoom 0,341, selección, resumen discontinuo) a 60 fps en ambos modos. 1 solo WebGL2 en glass (0 en Rendimiento), 0 `live`; 114 filas válidas y 24/24 filas de codo con cambio de trazado.
  - El coste del router recto y del codo es despreciable; la caída de Rendimiento con 60 tarjetas sigue siendo su CSS heredado de `main` (no los conectores) y su optimización queda pospuesta a otra rama/fase (§2).
  - Build OK: JS 1.086,13 kB (353,50 gzip), CSS 135,70 kB (23,28 gzip). Lint sin errores (sólo avisos preexistentes del kit/App).
  - **Correcciones (2026-12-21, `f026225`):**
    - **Botones del kit:** sin preflight de Tailwind, los `<button>` nativos que crean los componentes dentro de hosts de vidrio (`GlassButtonGroup`, `GlassTabs`, `GlassButton`, cierres de diálogo...) conservaban el estilo UA (`appearance: auto`, fondo gris, borde `outset`, padding). `src/lg.css` declara `@layer theme, base, components, utilities` y añade en `@layer base` `:where(button[data-glass-host], [data-glass-host] :where(button))` con `appearance: none`, fondo transparente, borde/padding/margin 0, radio 0 y fuente heredada; las utilidades Tailwind y el CSS sin capa de la app siguen teniendo prioridad. Verificado en glass oscuro/claro (dev y exe): botones de toolbar/tabs con `appearance: none`, fondo transparente, borde 0 y color heredado; 0 botones con estilo UA dentro de hosts en tablero, Ajustes, Codex, Exportar, Papelera y Ayuda; resto de diálogos y paneles conservan su aspecto.
    - **Handles tras el spawn:** `CardNode` medía los handles de la tarjeta recién creada mientras `card-spawn` (glass) o `.card-node.fresh`/`sg-deal` (Rendimiento) aplicaban `translate`/`scale`, dejando bounds obsoletos hasta recargar el proyecto. `src/CardNode.tsx` usa ahora `useUpdateNodeInternals(id)`: al asentar los muelles en glass (tras limpiar los estilos inline), en `animationend` de `sg-deal` en Rendimiento y como red de seguridad al limpiarse `fresh`. Verificado en dev (glass y Rendimiento) y en exe glass: la arista creada antes de recargar coincide con la de después (exe `M519.9996,233.6226…` vs `M520,233.6226…`, bbox `[683,136,331,77]`; antes daba `M466.1,476.5…`, alto 466).
    - Build tras las correcciones: JS 1.086,69 kB (353,71 gzip), CSS 136,03 kB (23,37 gzip). Lint sin errores (sólo avisos preexistentes del kit/App). Exe release recompilado con `npx tauri build --no-bundle` (`StoryGraph-liquid-glass.exe`, 9.674.240 bytes, 2026-12-21 18:50; `src-tauri/Cargo.toml` revertido) y verificado con CDP; perfil compartido reseteado a glass oscuro con demo.
  - **Estilo de conectores (2026-12-21, `92d1ee4`):**
    - `ThreadEdge.tsx`: nuevo `EdgePath` (renderiza `BaseEdge` + overlay `path.sg-edge-pulse` con `pathLength=100`, mismo `d`, `aria-hidden`, `pointer-events: none` y `--sg-edge-delay` desde `pulseDelay(edge.id)`; pasa las props de etiqueta a `BaseEdge` para paridad con `BezierEdge`) y `CurvedEdge` (`getBezierPath` + `EdgePath`). Todos los routers (`OrthogonalEdge`, `FloatingCurvedEdge`, `AnchoredOrthogonalEdge`, `CurvedEdge` y fallbacks) pasan por `EdgePath`; el pulso se monta en glass y en Rendimiento para aristas no resumen (`dd65197`).
    - `App.css`: la arista `animated` pierde guiones y animación (`stroke-dasharray: none; animation: none`) en ambos modos (se retira `edgeflow`); `.sg-edge-pulse` es un destello neón (oscuro `#f4fffe` con glow teal/violeta; claro `#ffffff` con glow equivalente) con `sg-edge-pulse-move` (offset 12 → -100, ease-in-out) y `sg-edge-pulse-fade` (opacidad 0 → 1 → 0), ambos de 3,6 s y con `animation-delay: var(--sg-edge-delay)`; `prefers-reduced-motion` deja `animation: none; opacity: 0`. El `.edge-summary` discontinuo no se toca.
    - Tema claro/oscuro: se quita de la toolbar en ambos modos (el `GlassTabs` de glass y el `.seg` de Rendimiento); queda sólo en Ajustes (`GlassTabs` en glass, `.seg` en Rendimiento). `THEME_TABS` y `toggleTheme` del `Board` se eliminan; el tema sigue persistiendo en el store.
    - Verificado en dev (CDP/Edge, ventana al frente): en glass y Rendimiento, oscuro/claro, las 4 combinaciones (Anclado/Flotante × Curvo/Recto) dan aristas normales con `stroke-dasharray: none`, `animation: none`, 1 pulso con el mismo `d`, `pathLength=100`, animaciones `sg-edge-pulse-move, sg-edge-pulse-fade` de 3,6 s, `pointer-events: none` y offsets avanzando hacia el destino en el muestreo; el resumen de grupo queda `4px, 6px`, sin animación y con 0 pulsos. Con `prefers-reduced-motion: reduce` el pulso queda `animation: none; opacity: 0`. La toolbar ya no contiene el selector de tema en ninguno de los dos modos; Ajustes sigue cambiando `data-theme` en ambos. Clic de selección sobre la arista OK; codo en recto: arrastre persiste `elbow: 43`, base y pulso comparten el nuevo `d`, Ctrl+Z vuelve a `null` y Ctrl+Shift+Z lo restaura; consola sin errores.
    - Build OK: JS 1.086,78 kB (353,84 gzip), CSS 136,81 kB (23,56 gzip). Lint sin errores (sólo avisos preexistentes). Sin bench formal de FPS rehecho para el pulso (verificado en dev y build web).
    - Release (2026-12-21, sin bench por petición): `npx tauri build --no-bundle` OK (1m 07s de compilación Rust); copiado `src-tauri/target/release/storygraph.exe` (9.674.752 bytes, 19:59, FileVersion/ProductVersion 0.1.0) a `StoryGraph-liquid-glass.exe`; `src-tauri/Cargo.toml` revertido tras el build. Workflow de GitHub Releases y script de versión en `78d8ba0`: `tauri-apps/tauri-action@v1`, `windows-latest`, Node 22, Rust stable; comprueba versión/tag, ejecuta lint y publica MSI + NSIS + portable (`StoryGraph_<version>_x64-portable.exe`); `actionlint` sin errores; `npm run version:check` (0.1.0) y `npm run lint` OK; no se disparó el workflow (requiere merge a `main` y tag/dispatch).

## 4. Protocolo de trabajo por fase

1. Implementar sólo la fase en curso.
2. `npm run build` (y lint/tests si aplica).
3. Actualizar §1 (estado) y §5 (bitácora) de este archivo.
4. Commit de la fase (mensaje claro) y push si aplica.
5. Resumen al usuario y **esperar aprobación** antes de la siguiente fase.

## 5. Registro de avances (bitácora)

| Fecha | Fase | Resultado | Commit |
|---|---|---|---|
| 2026-12-18 | — | Plan creado; pendiente Fase 0 | — |
| 2026-12-18 | 0 | PR #6 completado en `main` (faltaba `e7fb3bd`); rama `feat/theme-global-glass`; build web y Tauri OK | `c9b62bc` / `b999d7c` |
| 2026-12-18 | 1 | Tailwind v4 + alias `@` + kit completo (38 archivos, UI SDK beta.13); build OK; parche `erasableSyntaxOnly` en `glass-wave-renderer.ts` | `9b4dca0` |
| 2026-12-18 | 2 | `mode` glass/performance, tokens planos, fondo estático/animado, Ajustes estructural, toggles fuera de toolbar; verificado en navegador | `041d279` |
| 2026-12-18 | 3 | Tarjetas con `GlassCard` (glow y anillo como capas hijas), `card-shine`/`sg-deal` sólo en Rendimiento, spawn fijo con muelles JS, default `glass` y caída sin WebGL2; verificado en navegador | `4297ad5` |
| 2026-12-18 | 4 | Toolbar con `GlassButtonGroup`/`GlassTabs`, composer con `GlassLayer` en glass y CSS original en Rendimiento; acciones y cambio de modo verificados en navegador | `8fe61ea` |
| 2026-12-18 | 5 | Diálogos (`GlassDialog`/`GlassModal`/`glass-dialogs.tsx`), menú contextual con `GlassMenu`, paleta con `GlassInput`, Ajustes con `GlassTabs` y paneles planos; ramas Rendimiento y diálogos nativos intactos; verificado en navegador en ambos modos y temas | `1d0000f` |
| 2026-12-18 | 6 | Limpieza: fuera `[data-style='liquid']`, SVG `#liquid`/`.liquid-filter` y sección liquid de `App.css`; `prism-border` condicional y `card-shine` sólo Rendimiento; CSS muerto y referencias §7 al día; verificado en navegador (ambos modos) y build OK | `ade5589` |
| 2026-12-21 | 7 | Exe release y bench real 6/20/60 × reposo/arrastre × modos/temas en `docs/theme-glass-bench.md`; optimización de luz de puntero en tarjetas (`pointerViews`/`pointerLight`), 1 solo WebGL2, cero `live`; glass ~60 fps reposo y ~54 con 60 arrastrando; Rendimiento con 60 ~31–33 fps por CSS heredado (documentado, sin cambiar aspecto); arranque medido | `ceb2e5f` |
| 2026-12-21 | 8 | Conectores: dos ejes (`linkAnchor`/`linkRoute`, default Anclado+Curvo), 4 routers con `getSmoothStepPath` y fallback a curvo, codo ajustable (`Connection.elbow` + handle `EdgeLabelRenderer`), preview y resumen con el mismo router, Ajustes con Anclaje/Trazado; migración de `linkStyle`; verificado en navegador y bench real en anexo Fase 8 (glass 6/20/60 a 60 fps también con recto+codo; Rendimiento 6/20 a 60 y 60 con CSS heredado ~44–49; casos 60; coste de conectores despreciable; optimización de Rendimiento pospuesta) | `0eae65b` |
| 2026-12-21 | 8 (fix) | Botones nativos del kit sin estilo UA (reset en `@layer base` de `lg.css`) y handles re-medidos al asentar el spawn (`useUpdateNodeInternals` en `CardNode.tsx`); verificado glass oscuro/claro, Rendimiento y exe release recompilado | `f026225` |
| 2026-12-21 | 8 (estilo) | Conectores en glass: línea lisa + pulso neón origen→destino (3,6 s, ease-in-out, desfase por arista, `prefers-reduced-motion`); resumen sigue discontinuo; verificado en dev (4 routers, claro/oscuro, codo/undo/redo, selección) | `92d1ee4` |
| 2026-12-21 | 8 (estilo) | Pulso neón también en Rendimiento (línea lisa en ambos modos, resumen discontinuo) y selector de tema claro/oscuro movido de la toolbar a Ajustes en ambos modos; verificado dev (8 combinaciones modo/tema/router, toolbar sin tema, Ajustes OK) y build/lint | `dd65197` |
| 2026-12-21 | 8 (release) | Exe release recompilado sin bench (9.674.752 bytes, 0.1.0) y repo preparado para GitHub Releases: workflow tag `v*`/dispatch con MSI+NSIS+portable, script `version:bump`/`version:check`, README y versiones sincronizadas; `actionlint` y lint OK | `78d8ba0` |

## 6. Cómo retomar tras una interrupción

1. Leer §1 y §5; comprobar `git status --short` y `git branch --show-current`.
2. Verificar que la rama sea la de la fase en curso; no tocar los untracked del usuario.
3. Continuar desde la próxima fase pendiente (o terminar la marcada “En curso”).
4. Si hay dudas de diseño, están en §2 y §9.

## 7. Referencias del proyecto y entorno

- Repo: `D:\SteamLibrary\apps git\nodewriter clon` (remoto `https://github.com/SebastianVK/Nodewriterclon.git`).
- App: React 19 + `@xyflow/react` 12 + zustand 5 + Dexie; Vite 8; Tauri 2 (sin plugin npm de Tauri en `package.json`, sólo CLI en devDeps).
- CSS: `src/index.css` (tokens `:root`, `[data-theme='dark']`, `[data-mode='glass']` planos y `color-scheme`), `src/App.css` (base de Rendimiento + overrides/ajustes `[data-mode='glass']` al final), `src/lg.css` (Tailwind del kit, importado en `main.tsx`).
- JSX clave: `src/App.tsx` (toolbar ~3050, `SettingsModal` ~1871, `toEdge`/`buildBoardEdges` ~195, backdrop ~3533), `src/CardNode.tsx`, `src/GroupNode.tsx`, `src/IdeaComposer.tsx`, `src/ThreadEdge.tsx` (router de aristas, codo y `PrototypeConnectionLine`), `src/glass-dialogs.tsx`, `src/store.ts` (`theme`, `mode`, `linkAnchor`, `linkRoute`, `setConnectionElbow`; persist con migración de `style`/`linkStyle` viejos), `src/types.ts` (`Connection` con `elbow?`, `LinkAnchor`, `LinkRoute`).
- Exes de prueba: `D:\SteamLibrary\apps git\storygraph-builds\`. Todos comparten `com.sebastianvk.storygraph` y perfil WebView2 → mismo localStorage; ejecutar de uno en uno. Abren con demo sembrada (START + “La llamada” + “El cruce”); para resetear: `localStorage.clear()` + reload.
- Bench (temp): `D:\Usuarios\Hp\AppData\Local\Temp\opencode\` → `cdp-eval.mjs`, `drag-fps.mjs`, `ab-glass.mjs`, `expr-idle-fps.js`, `expr-nodes.js`, `expr-setup.js`, `expr-reset.js`, `click-point.ps1`, `focus-app.ps1`, `capture-existing.ps1`, `shot-window.ps1`; Fase 7: `bench-startup.ps1`, `bench-app.mjs`, `diag-perf.mjs`, `diag-drag.mjs`, `diag-drag2.mjs`, `diag-metrics.mjs`, `diag-script.mjs`, `prep-startup.mjs`, `bench-phase7-raw.json`, `bench-phase7-raw2.json`; Fase 8: `bench-phase8.mjs`, `bench-phase8-raw.json`, `sg-cdp.mjs`, `test-routing.mjs`, `test-elbow-drag.mjs`, `test-migration.mjs`, `test-visual.mjs`; estilo de conectores: `test-pulse-routers-ui.mjs`, `test-elbow-pulse.mjs`, `verify-pulse-final.mjs`.
- Informe de bench: `docs/theme-glass-bench.md` (Fase 7 + anexo Fase 8). Exe de prueba: `StoryGraph-liquid-glass.exe` (recompilado tras el estilo de conectores y el tema en Ajustes, `78d8ba0`, sin bench nuevo); la referencia de `main` se compiló en un worktree temporal (`StoryGraph-main-ref.exe`) y se eliminó tras medirla.
- Releases: local `npx tauri build --no-bundle` → copiar `src-tauri/target/release/storygraph.exe` a `storygraph-builds`; GitHub `.github/workflows/release.yml` (tag `v*` o `workflow_dispatch` → MSI + NSIS + portable) y `scripts/bump-version.mjs` (`npm run version:bump -- X.Y.Z`, `npm run version:check`); instrucciones en `README.md`. El workflow sólo corre cuando el archivo está en la rama del tag/`main` (requiere merge del PR).
- La ventana debe estar al frente y el clic ser real; `Page.bringToFront` no basta (si no, WebView baja a 30 fps).
- Equipo: i5-8265U, 1366×768 (área 1366×728), dpr 1, 60 Hz, WebView2 158, Rust 1.98, Node 22.23.
- No tocar: `.agents/skills/glisse/`, `Brainstorming Canvas.zip`, `bench-results.json`.

## 8. Línea base medida (referencia para el bench)

- Arranque Tauri histórico: `frontend_ready` ≈ 618 ms mediana; ventana 1366×768; MSI 3.20 MiB, NSIS 2.20 MiB. En Fase 7 no se reproduce: en esta sesión `frontend_ready` mediana glass 1.070 ms y Rendimiento 1.019 ms; `main` en el mismo entorno con `StoryGraph-main-ref.exe`: mediana 1.003 ms (1.477 frío, luego 1.028/1.003/999/963), así que frente a `main` glass añade ~67 ms y Rendimiento ~16 ms.
- Bench Fase 7 (exe release, `docs/theme-glass-bench.md`, mediana de 3):
  - glass: 6 y 20 tarjetas 60 fps reposo / 59,5–60 arrastre; 60 tarjetas 60 reposo / ~54 arrastre en oscuro y claro.
  - Rendimiento: 6 y 20 tarjetas 55–60 fps; 60 tarjetas ~31–33 fps (reposo y arrastre) por el `backdrop-filter` de cada tarjeta sobre el fondo animado heredado de `main`.
  - 1 solo contexto WebGL2 en glass (0 en Rendimiento), cero `live`; 12/26/66 hosts y canvas en glass con 6/20/60 tarjetas.
- Bench Fase 8 (exe release recompilado, `docs/theme-glass-bench.md` anexo Fase 8, mediana de 3):
  - glass oscuro 6/20/60: curvo y recto+codo a 60 fps en reposo, arrastre de tarjeta y arrastre de codo (p95 16,8–17,0 ms, 0 frames lentos); glass claro 60 recto a 60 fps en reposo y arrastre (sin codo en el control).
  - Rendimiento oscuro 6/20: curvo y recto+codo a 60 fps (reposo, arrastre y codo). Rendimiento 60: curvo 48,8 reposo / 44,6 arrastre; recto+codo 48,7 / 43,6 / 46,6, p95 33,4 ms y 4–6 frames lentos en ambos trazados: el coste del router y del codo es despreciable; el límite es el CSS heredado de `main` (en Fase 7 dio 31–34 fps con la misma hoja; variación de entorno/GPU).
  - Casos especiales (25 nodos, grupo plegado con resumen discontinuo sin codo, pareja pegada, Start vertical con codo, zoom 0,341, tarjeta seleccionada): 60 fps en ambos modos; 19 aristas rectas, 18 handles. 1 solo WebGL2 en glass (0 en Rendimiento), 0 `live`; hosts listos 11/25/65 de 12/26/66 en glass y 29/30 en casos; 114 filas válidas, 24/24 de codo con cambio de trazado, 0 modales.
- 6 tarjetas (bench previo, exe, ventana al frente, CDP rAF + clic real):
  - Kit `GlassCard` (sin `live`, fondo animado apagado): 60,5 fps reposo; 60,4/59,6 fps arrastrando; 0 frames lentos.
  - glisse: ~37 fps reposo/arrastre; descartado.
- Bench sintético: `blur` 60 fps con 20 y 60 tarjetas; `liquid` (SVG) 60 fps con 20 y 37–53 con 60; glisse 5–10 fps con 20 y ~1,9 con 60.
- `live` del kit: repintaba la página cada frame (~480 s de CPU del renderer); prohibido.
- Pendiente de medir: nada del alcance del tema ni de conectores; cubierto por Fases 7 y 8.

## 9. Especificación de conectores (Fase 8)

> Estado: implementado y verificado en Fase 8 (rama `feat/connectors`); se conserva la especificación como referencia.

- **Dos ejes:** `linkAnchor: 'anchored' | 'floating'` (actual anclado/prototipo) y `linkRoute: 'curved' | 'orthogonal'`. Sustituyen a `linkStyle`.
- **Migración:** `anclado → anchored`, `prototipo → floating`; `route` por defecto `curved`. Default global: **Anclado + Curvo**.
- **Combinaciones:** anclado+curvo = `BezierEdge` actual; flotante+curvo = Q del prototipo actual; anclado+recto = `getSmoothStepPath` con posiciones de handles guardados; flotante+recto = lado elegido hacia el otro nodo (eje dominante) y `getSmoothStepPath`.
- **`getSmoothStepPath`** (de `@xyflow/system`): ya redondea los quiebres con `Q` (`borderRadius`, `offset`) y acepta `centerX`/`centerY` y `stepPosition` (por defecto 0.5). `centerX`/`centerY` sólo aplican con puertos opuestos (L↔R, T↔B).
- **Hacia atrás:** si el destino queda detrás del lado de salida, esa arista cae a curvo (en anclado con puertos fijos; en flotante puede pasar si las cajas se solapan y el lado elegido queda de espaldas al destino).
- **Codo ajustable:** `Connection.elbow?: number` (offset en unidades de flujo respecto al centro por defecto; 0 para conexiones viejas). `toEdge`/`buildBoardEdges` lo pasan en `data` del `Edge`. Handle en el punto medio del segmento libre; sólo en recto, sin fallback y con puertos opuestos; visible en hover/selección. Implementación con `EdgeLabelRenderer`, captura de puntero, `stopPropagation`, estado local durante el arrastre y escritura en el store al soltar (una entrada de historial). No se muestra en L, mismo lado, lazo ni fallback.
- **Preview de arrastre:** mismo router que la arista final; `PrototypeConnectionLine` pasa a cubrir ambos trazados.
- **Resumen de grupo:** conserva el discontinuo; mismo router.
- **Estilo visual (ambos modos, 2026-12-21):** línea base lisa (sin guiones) con el gradiente `#sg-edge-grad` y flecha `#sg-arrow`; overlay `path.sg-edge-pulse` (glass y Rendimiento, aristas no resumen) con pulso neón que entra por el origen, recorre el trazado y sale por el destino (3,6 s, ease-in-out, desfase estable por id). El resumen de grupo conserva el discontinuo (4/6) y no monta pulso. El antiguo discontinuo animado de `main` (7/9 + `edgeflow`) se retira también en Rendimiento.
- **UI:** Anclaje y Trazado en Ajustes (dos `GlassTabs`); sustituyen a la fila temporal Hilos. La toolbar no lleva control de hilos ni tampoco el selector de tema claro/oscuro: el tema está sólo en Ajustes en ambos modos (`GlassTabs` en glass, `.seg` en Rendimiento).
- **Bench de la fase:** arrastre y creación con recto y con codo a 6/20/60 tarjetas, ambos modos; casos: tarjetas pegadas, grupos plegados, cápsula Start, zoom bajo, seleccionadas, resumen discontinuo. Coste esperado despreciable; sólo la arista arrastrada recalcula por frame.

## 10. Riesgos y avisos

- UI SDK está en beta (`0.1.0-beta.13`); API puede cambiar.
- El snapshot del kit no ve blobs con `filter`, sombras, pseudo-elementos, gradientes cónicos ni otros canvas: el vidrio se apoya en el fondo reconstruido y no refracta otras tarjetas.
- El kit completo + UI SDK puede afectar bundle/arranque; medir `frontend_ready` en Fase 7 y comparar con 618 ms.
- 60 tarjetas con `GlassCard` + muelles JS es el escenario no medido; el bench decide si ajustar `tint`/`blur` o recomendar Rendimiento.
- `GlassDialog` no es un contenedor scrolleable: el scroll va en un hijo (`min-h-0 overflow-y-auto`).
- Los exes comparten localStorage: probar de uno en uno.
- `tauri build` reescribe `src-tauri/Cargo.toml` (`features = []`): revertir antes de commitear.
- En `prefers-reduced-motion`, los muelles y transiciones deben quedar quietos (el kit ya lo hace en sus componentes; los muelles JS de nodos deben respetarlo); el pulso neón de las aristas se desactiva y queda la línea lisa.
- El pulso neón añade un `path` animado por arista en ambos modos; no se rehizo el bench formal de 60 aristas con el pulso (sólo verificación funcional en dev). Si se nota coste con muchas aristas, medir antes de optimizar.
