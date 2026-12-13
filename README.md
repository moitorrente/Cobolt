# Cobolt

IDE web minimalista para **IBM Enterprise COBOL** (formato fijo, columnas 1–80) y **Oracle Pro\*COBOL (`EXEC SQL`)**, 100% vanilla y client-side (funciona directamente desde `index.html` o como PWA).

## Características principales

- **Editor de formato fijo (columnas 1–80) virtualizado**: renderizado por viewport fluido en ficheros de más de 4.000 líneas, regla superior de columnas, guías visuales en columnas 7, 8, 12, 72 y 80, aviso de desbordamiento (> col 72) y pila rápida de deshacer/rehacer (`Ctrl+Z` / `Ctrl+Y`).
- **Configuración de visualización (`Ctrl+,`)**: temas de resaltado de sintaxis (**Estándar**, **COBOL 3270 (ISPF)**, **3270 Verde**, **3270 Ámbar** y **Alto Contraste**), tamaño de fuente, densidad de línea y visibilidad de regla, guías y márgenes.
- **Analizador de variables y trazabilidad (Data Lineage)**: árbol jerárquico por sección (`FILE`, `WORKING-STORAGE`, `LOCAL-STORAGE`, `LINKAGE`), referencias cruzadas Lectura/Escritura con origen/verbo (`MOVE`, `STRING`, `ORACLE`, `CALL`, etc.), filtros (`Sin usar`, `Solo lectura`, `Sin inicializar`, `SQL :HV`) e inspector contextual al pasar o hacer clic.
- **Ocurrencias en vivo, `F2` y `F3`**: resaltado automático de apariciones (`D`/`R`/`W`), navegación rápida entre ocurrencias con `F3` / `Shift+F3` y **renombrado inteligente (`F2`)** validando antes que ninguna línea desborde la columna 72.
- **Utilidades de columnas y formato (1–80)**: alineación automática de `PIC` y `VALUE` en `DATA DIVISION`, renumeración/limpieza de columnas 1–6 y estampado/limpieza de marcas de cambio en columnas 73–80 respetando la columna 72.
- **Autocompletado ligero (`Ctrl+Space`)**: sugerencias de variables declaradas (con su `PIC`), niveles `88`, párrafos y verbos COBOL.
- **Analizador de párrafos, flujo y Oracle Pro\*COBOL**: índice con detección de párrafos huérfanos y *fall-through*, **grafo interactivo SVG** en vista dividida o modal, inventario de `CALL`, `COPY`/`EXEC SQL INCLUDE`, cursores, `SQLCODE`, ficheros y exportación de informes (Markdown / JSON).
