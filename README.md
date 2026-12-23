# StoryGraph

Aplicación de escritorio para escribir historias con un tablero de nodos. Construida con React 19, TypeScript, Vite, React Flow (`@xyflow/react`), Zustand, Dexie y Tauri 2.

Tiene dos modos visuales: **Liquid glass** (kit completo con WebGL2) y **Rendimiento** (vidrio CSS ligero), con variantes clara y oscura. Los conectores admiten anclaje Anclado/Flotante, trazado Curvo/Recto, codo ajustable y un pulso neón de origen a destino.

## Datos y almacenamiento

En la app de escritorio (Tauri) cada proyecto se guarda en disco:

```
%APPDATA%/StoryGraph/
  projects/<project-id>/
    project.json       # formato storygraph-backup v1 (el mismo del backup .zip)
    project.json.bak   # versión anterior
    images/<image-id>.<ext>
  migration-v1.json    # marcador de la migración one-shot
```

- Autosave con debounce (~800 ms), cola serial por proyecto y volcado al cerrar la ventana.
- Escritura atómica (`tmp` → `fsync` → `rename`) con `.bak` de la versión anterior.
- Imágenes servidas por protocolo propio `sg://` (`convertFileSrc`), no en base64.
- La primera vez copia `localStorage['storygraph-v2']` y las imágenes de Dexie
  (`storygraph-images`) al disco sin borrar el origen. Los ajustes (tema, modo, conectores y
  último proyecto) siguen en `localStorage['storygraph-settings']`.
- En navegador (`npm run dev`) no hay disco: sigue usando `localStorage['storygraph-v2']` +
  Dexie, y el backup `.zip` se genera/lee con JSZip.
- `STORYGRAPH_DATA_DIR` permite usar otra carpeta de datos (útil para pruebas).

## Desarrollo

Requisitos: Node.js 22+, npm y Rust estable (para la app de escritorio).

```bash
npm install
npm run dev        # servidor web en http://localhost:5173
npm run lint       # oxlint
npm run build      # tsc -b + vite build
npx tauri dev      # app de escritorio en desarrollo
```

## Compilar el ejecutable local (Windows)

```bash
npx tauri build --no-bundle
```

El binario queda en `src-tauri/target/release/storygraph.exe`. El comando reescribe `src-tauri/Cargo.toml` añadiendo `features = []`; revertir ese cambio antes de commitear (`git checkout -- src-tauri/Cargo.toml`).

Para generar instaladores locales (MSI + NSIS):

```bash
npx tauri build
```

## Releases en GitHub

El workflow [`.github/workflows/release.yml`](.github/workflows/release.yml) compila la app en `windows-latest` y crea una GitHub Release con:

- instalador NSIS (`StoryGraph_<versión>_x64-setup.exe`),
- instalador MSI (`StoryGraph_<versión>_x64_en-US.msi`),
- ejecutable portable (`StoryGraph_<versión>_x64-portable.exe`).

Se dispara de dos formas:

1. **Al pushear un tag `vX.Y.Z`** (recomendado):
   ```bash
   npm run version:bump -- X.Y.Z
   git add package.json package-lock.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
   git commit -m "chore(release): vX.Y.Z"
   git tag vX.Y.Z
   git push origin <rama>
   git push origin vX.Y.Z
   ```
2. **Manualmente** desde GitHub: *Actions → Release → Run workflow*. Usa la versión que ya esté en `src-tauri/tauri.conf.json` y crea/actualiza el tag `vX.Y.Z` si no existe.

El workflow comprueba que `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` y `src-tauri/Cargo.lock` tengan la misma versión (`npm run version:check`) y que el tag coincida con ella antes de construir.
