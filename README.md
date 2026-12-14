# Cobolt

IDE web minimalista para **IBM Enterprise COBOL** (formato fijo, columnas 1–80) y **Oracle Pro\*COBOL (`EXEC SQL`)**, 100 % vanilla y *client-side* (sin bundler ni dependencias externas). Funciona abriendo `index.html`, como PWA o mediante el único fichero autónomo hipercomprimido `cobolt-standalone.html`.

## Características principales

### Editor y navegación avanzada
- **Editor de formato fijo virtualizado (cols 1–80)**: renderizado fluido en ficheros de más de 4.000 líneas, regla superior de columnas, guías en columnas 7, 8, 12, 72 y 80, aviso de desbordamiento (`> col 72`) y pila rápida de deshacer/rehacer (`Ctrl+Z` / `Ctrl+Y`).
- **Vista dividida del mismo archivo (`Ctrl+\` o botón `Dividir`)**: dos paneles sincronizados sobre el mismo programa para consultar `DATA DIVISION` / `WORKING-STORAGE` mientras editas `PROCEDURE DIVISION`, con cambio de orientación horizontal/vertical (`↕ / ↔`), separador redimensionable y botones rápidos (`DATA DIV` / `PROC DIV`).
- **Modo selección por columnas (`Alt+Arrastrar` o `Alt+Shift+Flechas`)**: selección rectangular de columnas concretas (p. ej. cols `1–6`, col `7` o cols `73–80`) para escribir en bloque vertical, borrar o copiar/cortar/pegar verticalmente.
- **Emparejado y salto de bloques COBOL (`Ctrl+M`)**: resalta inicio, ramas intermedias (`ELSE`, `WHEN`) y cierre de `IF`/`END-IF`, `EVALUATE`/`END-EVALUATE`, `PERFORM` inline/`END-PERFORM`, `EXEC SQL`/`END-EXEC`, paréntesis `( )` y terminadores explícitos (`END-READ`, `END-CALL`, etc.), permitiendo saltar entre apertura y cierre.
- **Marcadores de línea (*Bookmarks*)**: pon o quita marcadores en el margen izquierdo o con `Ctrl+F2`, navega entre ellos con `F2` / `Shift+F2` y consulta, filtra o **copia solo las líneas marcadas** desde el panel inferior.
- **Buscar, listar todas las líneas y Reemplazar en selección + Regex (`Ctrl+F` / `Ctrl+H`)**: búsqueda literal o por expresiones regulares (`.*`), botón **Todas** para listar todas las líneas coincidentes en el panel inferior clicable, y opción **En sel.** en `Ctrl+H` para limitar `Reemplazar todos` al bloque o rectángulo seleccionado.
- **Menú contextual (`Clic derecho`)**: acceso directo a acciones de variables/párrafos, bloque en columnas, marcadores, salto de bloque, portapapeles, formato y Diff (`Shift+Clic derecho` conserva el menú nativo del navegador).

### Análisis estático, formato y comparación
- **Analizador de variables y referencias**: árbol jerárquico por sección (`FILE`, `WORKING-STORAGE`, `LOCAL-STORAGE`, `LINKAGE`), usos Lectura/Escritura (`R`/`W`/`RW`) con la línea exacta de uso, filtros (`Sin usar`, `Solo lectura`, `Sin inicializar`, `SQL :HV`) e inspector flotante.
- **Ocurrencias en vivo, `F3` y Renombrado inteligente (`F4`)**: resaltado automático de lecturas, escrituras o palabras bajo el cursor; salto rápido entre apariciones con `F3` / `Shift+F3` y renombrado con vista previa (`F4`) validando antes que ninguna línea desborde la columna 72.
- **Comparador de cambios (*Diff*)**: dos modos separados en **Diff**:
  - *Diff del archivo actual*: compara el editor contra su estado original o contra otro archivo local (con salto al editor al hacer clic en la línea).
  - *Comparar dos archivos*: compara dos ficheros locales cualesquiera (*Archivo A* vs *Archivo B*), arrastrando o seleccionando ambos, en vista *Lado a lado* o *Unificado*, con opciones `Solo cols 7–72`, `Ignorar espacios`, navegación entre cambios y copia de parche `.diff`.
- **Utilidades de columnas y formato (1–80)**: alineación automática de `PIC` y `VALUE`, renumeración/limpieza de columnas 1–6 y estampado/limpieza de marcas de cambio en columnas 73–80 respetando la columna 72.
- **Autocompletado ligero (`Ctrl+Space`)**: sugerencias de variables declaradas (con su `PIC`), niveles `88`, párrafos y verbos COBOL.
- **Configuración de visualización (`Ctrl+,`)**: panel compacto en 3 pestañas (*Apariencia*, *Editor*, *Guías y UI*) con temas de sintaxis (**Estándar**, **COBOL 3270 (ISPF)**, **3270 Verde**, **3270 Ámbar** y **Alto Contraste**), atenuado de comentarios, espacios visibles (`·`), espacios al final de línea y toggles de interfaz.
- **Párrafos, flujo y Oracle Pro\*COBOL**: detección de párrafos huérfanos y *fall-through*, **grafo interactivo SVG** (vista dividida o pantalla completa), inventario de `CALL`, `COPY`/`EXEC SQL INCLUDE`, cursores, `SQLCODE`, ficheros y exportación de informes (Markdown / JSON).

## Atajos de teclado

| Atajo | Acción |
| --- | --- |
| `Ctrl+F` / `Ctrl+H` | Buscar / Reemplazar (con Regex y *En selección*) |
| `F3` / `Shift+F3` | Siguiente / anterior ocurrencia (o coincidencia en búsqueda) |
| `Ctrl+F2` | Poner / quitar marcador en la línea actual |
| `F2` / `Shift+F2` | Ir al marcador siguiente / anterior |
| `F4` | Renombrado inteligente del símbolo bajo el cursor |
| `Ctrl+M` | Saltar entre inicio y cierre del bloque COBOL o `( )` |
| `Ctrl+\` | Abrir / cerrar vista dividida del mismo archivo |
| `Alt+Arrastrar` / `Alt+Shift+Flechas` | Selección rectangular por columnas |
| `Ctrl+Space` | Autocompletado COBOL |
| `Ctrl+/` | Comentar / descomentar línea o bloque (`*` en col 7) |
| `Tab` / `Shift+Tab` | Tabulación COBOL (Área A/B) e indentación |
| `Ctrl+K` / `Ctrl+G` | Paleta rápida / Ir a línea |
| `Ctrl+,` | Configuración de visualización |
| `Ctrl+S` / `Ctrl+Z` / `Ctrl+Y` | Guardar / Deshacer / Rehacer |

## Uso rápido y versión autónoma (`cobolt-standalone.html`)

- **Web / PWA**: abre [index.html](./index.html) en un navegador moderno o sírvelo mediante cualquier servidor HTTP estático.
- **Versión autónoma en un solo archivo**: abre directamente [cobolt-standalone.html](./cobolt-standalone.html) (~185 KB, incluye todo el HTML, CSS, JS e icono comprimidos con GZip y autodescomprimidos en el navegador sin peticiones externas).
- **Regenerar `cobolt-standalone.html`** tras modificar los fuentes en PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\build-standalone.ps1
```

## Estructura del proyecto

- [index.html](./index.html): punto de entrada estándar y carga ordenada de módulos.
- [cobolt-standalone.html](./cobolt-standalone.html) y [build-standalone.ps1](./build-standalone.ps1): distribución autónoma comprimida y script de empaquetado.
- [css/](./css/): `tokens.css`, `layout.css`, `editor.css`, `panels.css`.
- [js/analyzer/](./js/analyzer/): `lexer.js`, `data-parser.js`, `proc-parser.js`, `diagnostics.js`, `index.js`, `symbols.js`.
- [js/editor/](./js/editor/): `highlighter.js`, `formatter.js`, `autocomplete.js`, `block-matcher.js`, `editor.js`.
- [js/ui/](./js/ui/): paneles laterales, `flow-graph.js`, `overlays.js`, `display-settings.js`, `format-panel.js`, `diff-modal.js`, `results-drawer.js`.
- [js/app.js](./js/app.js), [js/samples.js](./js/samples.js), [sw.js](./sw.js), [manifest.json](./manifest.json).
