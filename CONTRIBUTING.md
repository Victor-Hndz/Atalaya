# Contributing

[Español](#español)

**A bug or an idea?** [Open an issue](https://github.com/Victor-Hndz/Atalaya/issues/new/choose), in English or Spanish. For a security problem, follow [SECURITY.md](SECURITY.md) instead.

**A change?** For anything bigger than a small fix, open an issue first so that we agree on it.

1. One change, one branch, one pull request to `main`.
2. Read the [rules that must not break](AGENTS.md#rules-that-must-not-break): no dependencies, no build, local only, a generic core.
3. Write the test first, then the least code that makes it pass. [making-changes.md](docs/ia/making-changes.md) explains it step by step.
4. Run `npm test` and `npm run types` (it downloads TypeScript, only to check), and try the page with `npm run demo`, never with your real boards.
5. Texts of the page go in English and Spanish. Agent docs (`docs/ia/`, `AGENTS.md`) are in English, and code comments in Spanish.

CI runs the tests on Linux (Node 22) and Windows (Node 24), and both must pass before merging.

**Running it from the code:** you only need [Node.js](https://nodejs.org) 22 or later and git. There is nothing to build: `npm start` opens Atalaya, and `npm run portable` makes the folder to download for your system in `dist/`.

**Publishing a version** (maintainers): raise `version` in `package.json` through a pull request, with what is new in `docs/releases/<version>.en.md` and `.es.md` (without them it is not published). Then tag `main` with `v<version>` and push the tag. The file of each system and the Docker image are tried, published and checked on their own; the package for Microsoft Store is uploaded by hand ([distribution.md](docs/ia/distribution.md)).

By taking part you accept the [code of conduct](CODE_OF_CONDUCT.md), and your changes are published under the [MIT license](LICENSE) of the project. With each commit you confirm that you have the right to contribute it under that license: it is yours, or whoever owns it lets you.

**Who is who**

| Who | Role | What they can do and what they answer for |
|---|---|---|
| [@Victor-Hndz](https://github.com/Victor-Hndz) | Owner and only maintainer | The only one with access to what is sensitive: the settings of the repository, its releases, the Docker image, the web, the Microsoft Store account and the private security reports. Reviews and merges, publishes versions, answers reports |
| Whoever opens an issue or a pull request | Contributor | No access: they work on their own copy. They answer for testing their change and for having the right to contribute it |

Write access is given by the owner by hand, to one person at a time, and this table changes with it.

## Español

**¿Un fallo o una idea?** [Abre una incidencia](https://github.com/Victor-Hndz/Atalaya/issues/new/choose), en español o en inglés. Si es un problema de seguridad, sigue [SECURITY.md](SECURITY.md#español).

**¿Un cambio?** Si es más que un arreglo pequeño, abre antes una incidencia para acordarlo.

1. Un cambio, una rama y una pull request a `main`.
2. Lee las [reglas que no se pueden romper](AGENTS.md#rules-that-must-not-break): sin dependencias, sin compilación, solo local y con un núcleo genérico.
3. Escribe primero el test y después el mínimo código que lo pase. [making-changes.md](docs/ia/making-changes.md) lo explica paso a paso, en inglés.
4. Pasa `npm test` y `npm run types` (descarga TypeScript, solo para comprobar), y prueba la página con `npm run demo`, nunca con tus tableros reales.
5. Los textos de la página van en español e inglés. La documentación para agentes (`docs/ia/`, `AGENTS.md`) va en inglés, y los comentarios del código en español.

La CI pasa los tests en Linux (Node 22) y Windows (Node 24), y los dos tienen que pasar antes de fusionar.

**Usarla desde el código:** solo hacen falta [Node.js](https://nodejs.org) 22 o posterior y git. No hay nada que compilar: `npm start` abre Atalaya y `npm run portable` crea en `dist/` la carpeta para descargar de tu sistema.

**Publicar una versión** (mantenedores): sube `version` en `package.json` con una pull request, con las novedades en `docs/releases/<versión>.es.md` y `.en.md` (sin ellas no se publica). Después etiqueta `main` con `v<versión>` y sube la etiqueta. El fichero de cada sistema y la imagen de Docker se prueban, se publican y se comprueban solos; el paquete de Microsoft Store se sube a mano ([distribution.md](docs/ia/distribution.md)).

Al participar aceptas el [código de conducta](CODE_OF_CONDUCT.md#español), y tus cambios se publican con la [licencia MIT](LICENSE) del proyecto. Con cada commit confirmas que tienes derecho a aportarlo con esa licencia: es tuyo, o su dueño te deja.

**Quién es quién**

| Quién | Papel | Qué puede hacer y de qué responde |
|---|---|---|
| [@Victor-Hndz](https://github.com/Victor-Hndz) | Dueño y único mantenedor | Es el único con acceso a lo delicado: los ajustes del repositorio, las versiones, la imagen de Docker, la web, la cuenta de Microsoft Store y los avisos privados de seguridad. Revisa y fusiona, publica las versiones y contesta a los avisos |
| Quien abre una incidencia o una pull request | Colaborador | Sin acceso: trabaja en su propia copia. Responde de probar su cambio y de tener derecho a aportarlo |

El permiso de escritura lo da el dueño a mano, a cada persona por separado, y esta tabla se cambia a la vez.
