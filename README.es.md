<div align="center">

<img src="docs/img/logo.svg" alt="" width="84" height="84">

# Atalaya Kanban

**Un tablero Kanban local y sin cuenta, que tu IA también puede usar.**

[![CI](https://github.com/Victor-Hndz/Atalaya/actions/workflows/ci.yml/badge.svg)](https://github.com/Victor-Hndz/Atalaya/actions/workflows/ci.yml)
[![Versión](https://img.shields.io/github/v/release/Victor-Hndz/Atalaya?label=versi%C3%B3n)](https://github.com/Victor-Hndz/Atalaya/releases/latest)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-blue)](LICENSE)
[![WCAG 2.2 AA, autoevaluado](https://img.shields.io/badge/WCAG_2.2-AA_autoevaluado-047857)](#accesibilidad)
[![Buenas prácticas de OpenSSF](https://www.bestpractices.dev/projects/18670/badge)](https://www.bestpractices.dev/projects/18670)
[![OpenSSF Baseline, nivel 2](https://www.bestpractices.dev/projects/18670/baseline)](https://www.bestpractices.dev/projects/18670/baseline-2)

[Web y guía](https://victor-hndz.github.io/Atalaya/es/) · [English](README.md) · **Español**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/board.es.dark.png">
  <img src="docs/img/board.es.png" alt="Un tablero de Atalaya con cuatro columnas y las tarjetas agrupadas por épica">
</picture>

</div>

- **Local.** Solo escucha en `127.0.0.1`, no pide cuenta y no sale a internet si tú no lo activas. Tus datos están en `~/.atalaya/` ([privacidad](https://victor-hndz.github.io/Atalaya/es/privacy.html)).
- **Sin instalar nada.** Extrae la carpeta en Windows, macOS o Linux y ábrela. No hacen falta permisos de administrador.
- **Hecho también para la IA.** Un servidor MCP da a Claude, Gemini, GitHub Copilot, Codex, Cursor y otras el mismo tablero que ves tú, y todo lo que hacen queda en el historial.
- **Deshacer sin miedo.** Cada cambio se guarda con su autor; `Ctrl+Z` deshace los tuyos, `Ctrl+Y` los rehace y, si algo sale muy mal, el tablero vuelve a como estaba en cualquier momento.
- **Compartido sin servidor.** Varias personas en el mismo tablero por una carpeta que todas tengáis, como una de OneDrive. El tablero va cifrado en ella: solo lo abre quien tenga tu invitación, que Atalaya redacta por ti. Si quieres, decides quién lee y quién cambia.
- **Ligera.** Sin dependencias, y cada cambio se guarda en milésimas de segundo: [las cifras, sus límites y cómo repetirlas](https://victor-hndz.github.io/Atalaya/es/performance.html).
- **En español e inglés**, con modo claro y oscuro.

## Empezar en Windows

Abre Terminal desde el menú Inicio (en Windows 10, PowerShell), pega esta orden y pulsa Intro. Descarga la carpeta `Atalaya` en tu carpeta de usuario y la abre en tu navegador:

```
cmd /c "curl -fLo Atalaya.zip https://github.com/Victor-Hndz/Atalaya/releases/latest/download/Atalaya-win-x64.zip && tar -xf Atalaya.zip && del Atalaya.zip && Atalaya\Atalaya.cmd"
```

La bienvenida te ayuda con lo demás: tu nombre, un acceso directo en el escritorio, las extensiones, tu IA y un tour guiado.

O con el zip:

1. Descarga [`Atalaya-win-x64.zip`](https://github.com/Victor-Hndz/Atalaya/releases/latest/download/Atalaya-win-x64.zip), de la última versión.
2. Extrae el zip entero donde quieras y haz doble clic en `Atalaya`. Se abre en tu navegador.

Con el zip, Windows puede preguntar la primera vez, porque viene de internet y no va firmado. Para que no lo haga: antes de extraerlo, clic derecho en el zip, «Propiedades», marca «Desbloquear» y acepta. Cada versión publicada la construye GitHub a partir de este código, y cualquiera puede comprobarlo: `gh attestation verify Atalaya-win-x64.zip --repo Victor-Hndz/Atalaya`.

Para actualizar, elige en «Guía y ayuda», «En tu equipo», si quieres que Atalaya te avise de las versiones nuevas o las instale sola; hasta entonces no busca ninguna. A mano: cierra Atalaya desde su menú y cambia la carpeta por la nueva. Tus datos no están en ella.

## Empezar en macOS o Linux

En [Empezar](https://victor-hndz.github.io/Atalaya/es/start.html#macos) está la orden que descarga la carpeta de cada sistema: Mac con chip de Apple, Mac con Intel y Linux x64. Después, abre `Atalaya.command` (macOS) o `atalaya.sh` (Linux) y todo es igual que en Windows. Son nuevas y no se han probado todavía en un Mac de verdad, solo en las pruebas automáticas: si algo falla, [cuéntalo](https://github.com/Victor-Hndz/Atalaya/issues/new/choose).

## Con Docker

Descarga [`compose.yaml`](compose.yaml) y, en su carpeta:

```
docker compose up -d
docker exec atalaya node app/key.js
```

La segunda escribe la dirección que la abre, solo en tu equipo: lleva la llave para tu navegador, y después basta con http://127.0.0.1:6431. Los tableros quedan en un volumen. Para actualizar: `docker compose pull` y lo mismo otra vez.

Va con la hora de Madrid. Si la tuya es otra, escríbela en un fichero `.env` junto a `compose.yaml`, por ejemplo `TZ=America/Mexico_City`, y repite `docker compose up -d`.

Si ya usas Atalaya y quieres otra para hacer pruebas, o para separar tableros, activa la extensión «Entornos en Docker»: las crea, las vacía y copia tableros de una a otra sin tocar la tuya.

## Usarla desde el repo

Hace falta Node 22 o posterior, en Windows, macOS o Linux. No hay `npm install` ni compilación.

| Orden | Qué hace |
|---|---|
| `npm start` | Arranca Atalaya en segundo plano, si no lo estaba, y la abre en http://127.0.0.1:6431 |
| `npm run server` | El servidor en esta consola, hasta Ctrl+C |
| `npm run demo` | Una demo con datos de ejemplo en http://127.0.0.1:6439. Se borra con Ctrl+C |
| `npm run portable` | Crea en `dist/` la carpeta del sistema en que lo ejecutes, con Node dentro, y su fichero comprimido |
| `npm test` | Todos los tests |
| `npm run types` | Comprueba los tipos. Descarga TypeScript en `dev/types/`: Atalaya no lo necesita |
| `npm run a11y` | La comprobación de accesibilidad, con el Edge o Chrome que tengas |
| `npm run bench` | Mide cuánto tarda y cuánto ocupa, con el Edge o Chrome que tengas y tableros inventados. Alrededor de un minuto |
| `npm run prerelease` | Todo lo que hay que probar antes de publicar: la página en tres navegadores, en el Chrome de un Android (con el SDK de Android) y en Safari en Mac, iPhone y iPad (en los Mac de GitHub), la carpeta portátil en Ubuntu y Fedora (con Docker), los tests y la accesibilidad, con un solo informe. Descarga Playwright en `dev/prerelease/`: Atalaya no lo necesita |

Para pasar opciones, llama a Node directamente: `node core/server.js --port 7000`, `node dev/demo.js --lang en`.

## Conectar tu IA

En Atalaya, abre **Guía y ayuda → Conectar una IA** y pulsa el botón de la tuya. Para hacerlo a mano, o con otra aplicación que admita servidores MCP locales, mira [mcp-setup.md](docs/ia/mcp-setup.md) (en inglés).

Los chats del navegador (Microsoft Copilot, Gemini, ChatGPT) no llegan a un programa de tu equipo. Para ellos hay una vía de copiar y pegar en el mismo sitio, y ves los cambios antes de aplicarlos.

## Extensiones

Se eligen por tablero, en **Extensiones**, en el menú de la izquierda: cada una tiene su ficha con qué hace, qué necesita, cómo se usa y sus ajustes.

| Extensión | Qué añade |
|---|---|
| Compartir tableros | Varias personas en el mismo tablero por una carpeta compartida, con avisos de conflicto |
| Horas | Tiempo de cada tarjeta dentro de tu jornada, con vacaciones y resúmenes |
| Git | Proyecto, rama, commits y ficheros de cada tarjeta |
| GitHub | Pull requests y CI de un repositorio, enlazadas a las tarjetas, que se mueven cuando avanzan, y qué salió en cada versión. Solo lee |
| Azure DevOps | Pull requests y work items enlazados a las tarjetas. Solo lee |

Ahí también se instalan las que hacen otras personas: pega la dirección de una del catálogo, mira qué es y de quién, y acepta. Para las demás, como la carpeta o el `.zip` que te dé tu empresa, marca antes «Permitir otras extensiones». Igual se instalan los paquetes: extensiones, columnas y ajustes ya preparados para una forma de trabajar, para un tablero nuevo o para añadir al tuyo. Una extensión es un programa, así que instala solo las de gente de la que te fíes.

Puedes [escribir la tuya](docs/ia/extensions.md) sin tocar el núcleo.

## Accesibilidad

Atalaya busca cumplir el nivel AA de las [WCAG 2.2](https://www.w3.org/TR/WCAG22/). Todo se puede hacer con el teclado, con el dedo y sin arrastrar, con el zoom al 400 % y con los temas de contraste alto de Windows. Una comprobación automática recorre todas las pantallas en cada cambio.

Es una autoevaluación, no un certificado. Se ha probado con el Narrador de Windows, no con otros lectores de pantalla. [Qué cumple y sus límites](https://victor-hndz.github.io/Atalaya/es/accessibility.html). Si algo te lo pone difícil, [cuéntalo](https://github.com/Victor-Hndz/Atalaya/issues/new/choose): se trata como un fallo.

## Colaborar

Los fallos, las ideas y las pull requests son bienvenidos, en español o en inglés. Empieza por [CONTRIBUTING.md](CONTRIBUTING.md#español). Para avisar de un problema de seguridad, mira [SECURITY.md](SECURITY.md#español).

El código se explica en [AGENTS.md](AGENTS.md) (reglas y mapa) y en [docs/ia/](docs/ia/), en inglés.

## Licencia

[MIT](LICENSE). La carpeta descargable lleva también Node.js, con su propia licencia en `runtime/LICENSE`.
