# Plan de mejoras de Hornalla (27-nov-2026)

Revisión de punta a punta: landing, herramienta, página de donantes, mapa, PWA, datos y despliegue.
Estado de partida: 106 tests pasan, el build compila, la actualización mensual del INDEC corre en GitHub Actions.

## 1. Ética y honestidad (prioridad alta)

| # | Problema | Dónde | Propuesta |
|---|---|---|---|
| E1 | El titular de la portada promete «La tecnología y la IA, al servicio…», pero Hornalla no tiene IA: solo arma un texto para pegar en una IA externa. Choca con la regla «no prometer lo que no está» de `IMPACTO-SOCIAL.md`. | `Landing.jsx` (h1, panel de herramientas) | Titular centrado en lo que hace (cuentas, despensa, pedidos y página para donantes). La IA aparece como ayuda opcional y externa, con la misma aclaración que ya tiene la pregunta frecuente. |
| E2 | El pedido para la IA dice «Estos son los datos reales» y pasa el costo de la canasta como si fuera el gasto del comedor. Una IA lo va a escribir como gasto real y el donante lo va a leer así. | `Herramienta.jsx` → `promptIA` | Rotularlo como «costo estimado de referencia (canasta del INDEC), no lo que gastamos». Obligar a la IA a decirlo como estimación. Separar lo real (personas, días, lo reunido) de lo estimado. |
| E3 | Al copiar el pedido para pegarlo en ChatGPT/Gemini/Claude, el aviso no dice que esa empresa guarda lo que se pega. | `Herramienta.jsx` → `PromptIA` | Aviso corto antes del botón: lo que pegues lo procesa otra empresa; no agregues nombres, teléfonos ni datos de quienes comen o donan. |
| E4 | Se usa «oficial» unas 28 veces («canasta oficial», «valores oficiales», «API oficial»), y `CLAUDE.md` lo prohíbe para que nadie piense que Hornalla es del Estado. | Landing, herramienta, instructivo | Reemplazar por «del INDEC» o «que publica el INDEC». Mantener «no es oficial» donde se aclara que Hornalla no lo es. |
| E5 | La landing describe la despensa como «lo que falta con cantidades oficiales», y eso cambió en la v2: ahora es inventario real y la lista de compras sale de Comidas. Falta la pestaña Comidas. | `Landing.jsx` (servicios, «Qué incluye», pasos) | Actualizar los textos a la v2. |

## 2. Funcionamiento

| # | Problema | Dónde | Propuesta |
|---|---|---|---|
| F1 | El service worker guarda respuestas parciales (206) del video: `cache.put` falla con pedidos por rango y deja errores en consola. | `web/public/sw.js` | No interceptar pedidos con `Range` ni video/audio. Guardar solo respuestas 200. |
| F2 | La caché crece sin límite (cada build deja archivos con hash nuevos) y la `VERSION` se cambia a mano, así que nunca se cambia. | `sw.js`, `vite.config.js` | Inyectar la versión en el build (hash o fecha). Al activar, borrar las cachés viejas y limitar la cantidad de entradas. |
| F3 | El botón «Instalar Hornalla» tiene un `role="button"` dentro de un `<button>`: es un elemento interactivo anidado y los lectores de pantalla lo leen mal. | `web/src/lib/pwa.js` | Dos botones hermanos dentro de un contenedor. |
| F4 | La despensa empareja alimentos por nombre libre: «Arroz» y «arroz », o «kg» y «g», pueden quedar como dos ítems. | `org-lib.js` (ya normaliza mayúsculas y espacios) | Verificar la conversión de unidades (g↔kg, cc↔litros) al sumar y descontar, con tests. |

## 3. Landing (rendimiento, privacidad y accesibilidad)

| # | Problema | Propuesta |
|---|---|---|
| L1 | Video de 580 KB con `preload="auto"` y JS de unos 160 KB comprimido en la portada: pesado para celulares con datos limitados, que son el público real. | `preload="metadata"`. Si `navigator.connection.saveData` está activo o la conexión es lenta, mostrar solo el póster. |
| L2 | Las tipografías vienen de Google Fonts y Google ve la IP de cada visita (pendiente #6). | Servir Public Sans desde el propio sitio (`@fontsource/public-sans` o archivos locales). |
| L3 | No hay Content-Security-Policy. | Agregar en `vercel.json` una CSP acorde (self, tiles de OpenStreetMap, `wa.me` y `mailto` son enlaces, no recursos). |
| L4 | No existe `og.png` para la vista previa al compartir (pendiente #6). | Generarla aparte (1200×630, la fogata y la frase). |

## 4. Reparto

| Tarea | Agente | Archivos |
|---|---|---|
| A. Landing: E1, E4 (landing), E5, L1 | Codex | `web/src/pages/Landing.jsx`, `web/src/extras.css`, `web/sitio.css` |
| B. PWA: F1, F2, F3 | OpenCode (Qwen) | `web/public/sw.js`, `web/src/lib/pwa.js`, `vite.config.js` |
| C. Herramienta: E2, E3, E4 (herramienta e instructivo) | OpenCode (GLM) | `web/src/pages/Herramienta.jsx`, `web/src/pages/Instructivo.jsx` |
| D. Privacidad: L2, L3 | Codex | `web/*.html`, `web/vercel.json`, `web/src/estilos.js`, `package.json` |
| F4 y L4 | Quedan para después (F4 con tests; L4 es una imagen). | |

Cada tarea toca archivos distintos para que las ramas se puedan mezclar sin conflictos.

## 5. Estado (30-nov-2026)

Hechas y mezcladas en `main`: E1, E2, E3, E4, E5, F1, F2, F3, L1, L2 y L3 (tareas A, B, C y D de Codex y OpenCode, con dos retoques: el service worker no borra las páginas base al podar la caché, y CSS para los botones del aviso de instalación). De paso se arregló que el `<title>` y las descripciones de las cinco páginas tenían los acentos rotos desde la migración a React.

Pendientes: F4 (unidades en la despensa, con tests) y L4 (`og.png`).
