# Atalaya

Tablero Kanban y gestor de tareas que corre en tu equipo: un servidor Node sin dependencias, una página HTML y un servidor MCP para que los agentes de IA usen el mismo tablero que tú.

Solo escucha en `127.0.0.1` y guarda los datos en `~/.atalaya/`, fuera de este repo.

## Usarla sin instalar nada (Windows)

`npm run portable` crea `dist/Atalaya-<versión>-win-x64.zip`: una carpeta con todo dentro, Node incluido. No hacen falta permisos de administrador.

1. Extrae el zip donde quieras y haz doble clic en `Atalaya`. Se abre en el navegador.
2. La bienvenida te pide tu nombre, explica las extensiones, crea el acceso directo con icono en el escritorio, conecta tu IA (Claude, Gemini, GitHub Copilot, Cursor…) y ofrece un tour por la aplicación. Se vuelve a abrir en «Guía y ayuda».
3. Para actualizar, cierra Atalaya desde el menú y cambia la carpeta por la nueva. Los datos están aparte, en `~/.atalaya/`.

## Uso desde el repo

Hace falta Node 22 o posterior. No hay `npm install` ni compilación.

| Orden | Qué hace |
|---|---|
| `npm start` | Arranca Atalaya con tus tableros, si no lo estaba, y la abre en el navegador (http://127.0.0.1:6431). Sigue en marcha hasta que pulses «Cerrar Atalaya» |
| `npm run server` | El servidor en esta consola, hasta Ctrl+C |
| `npm run demo` | Demo con datos de ejemplo, en http://127.0.0.1:6439. Se borra al cerrar con Ctrl+C |
| `npm run portable` | Crea la carpeta portátil y su zip en `dist/` |
| `npm test` | Todos los tests (núcleo y extensiones) |

Para pasar opciones, llama a Node directamente: `node core/server.js --port 7000`, `node dev/demo.js --dos-usuarios`.

## Desarrollo

Un cambio, una rama y una PR a `main`. La CI pasa los tests en Linux (Node 22) y Windows (Node 24).

- [AGENTS.md](AGENTS.md): reglas que no se pueden romper y mapa del código.
- [HANDOFF.md](HANDOFF.md): estado del proyecto y lo que falta.
- [docs/ia/making-changes.md](docs/ia/making-changes.md): cómo hacer un cambio, paso a paso.
- [docs/ia/mcp-setup.md](docs/ia/mcp-setup.md): conectar el servidor MCP a Claude, Gemini, GitHub Copilot, Cursor u otra IA.
