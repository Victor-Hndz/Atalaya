# Atalaya

Tablero Kanban y gestor de tareas que corre en tu equipo: un servidor Node sin dependencias, una página HTML y un servidor MCP para que los agentes de IA usen el mismo tablero que tú.

Solo escucha en `127.0.0.1` y guarda los datos en `~/.atalaya/`, fuera de este repo.

## Uso

Hace falta Node 22 o posterior. No hay `npm install` ni compilación.

| Orden | Qué hace |
|---|---|
| `npm start` | Atalaya con tus tableros, en http://127.0.0.1:6431 |
| `npm run demo` | Demo con datos de ejemplo, en http://127.0.0.1:6439. Se borra al cerrar con Ctrl+C |
| `npm test` | Todos los tests (núcleo y extensiones) |

Para pasar opciones, llama a Node directamente: `node core/server.js --port 7000`, `node dev/demo.js --dos-usuarios`.

## Desarrollo

Un cambio, una rama y una PR a `main`. La CI pasa los tests en Linux (Node 22) y Windows (Node 24).

- [AGENTS.md](AGENTS.md): reglas que no se pueden romper y mapa del código.
- [HANDOFF.md](HANDOFF.md): estado del proyecto y lo que falta.
- [docs/ia/making-changes.md](docs/ia/making-changes.md): cómo hacer un cambio, paso a paso.
- [docs/ia/mcp-setup.md](docs/ia/mcp-setup.md): conectar el servidor MCP a Claude, VS Code o Cursor.
