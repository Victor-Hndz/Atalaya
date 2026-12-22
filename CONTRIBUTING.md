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

**Publishing a version** (maintainers): raise `version` in `package.json` through a pull request, with what is new in `docs/releases/<version>.en.md` and `.es.md` (without them it is not published). Then tag `main` with `v<version>` and push the tag. The file of each system and the Docker image are tried, published and checked on their own; the package for Microsoft Store is uploaded by hand ([distribution.md](docs/ia/distribution.md)).

By taking part you accept the [code of conduct](CODE_OF_CONDUCT.md), and your changes are published under the [MIT license](LICENSE) of the project.

## Español

**¿Un fallo o una idea?** [Abre una incidencia](https://github.com/Victor-Hndz/Atalaya/issues/new/choose), en español o en inglés. Si es un problema de seguridad, sigue [SECURITY.md](SECURITY.md#español).

**¿Un cambio?** Si es más que un arreglo pequeño, abre antes una incidencia para acordarlo.

1. Un cambio, una rama y una pull request a `main`.
2. Lee las [reglas que no se pueden romper](AGENTS.md#rules-that-must-not-break): sin dependencias, sin compilación, solo local y con un núcleo genérico.
3. Escribe primero el test y después el mínimo código que lo pase. [making-changes.md](docs/ia/making-changes.md) lo explica paso a paso, en inglés.
4. Pasa `npm test` y `npm run types` (descarga TypeScript, solo para comprobar), y prueba la página con `npm run demo`, nunca con tus tableros reales.
5. Los textos de la página van en español e inglés. La documentación para agentes (`docs/ia/`, `AGENTS.md`) va en inglés, y los comentarios del código en español.

La CI pasa los tests en Linux (Node 22) y Windows (Node 24), y los dos tienen que pasar antes de fusionar.

**Publicar una versión** (mantenedores): sube `version` en `package.json` con una pull request, con las novedades en `docs/releases/<versión>.es.md` y `.en.md` (sin ellas no se publica). Después etiqueta `main` con `v<versión>` y sube la etiqueta. El fichero de cada sistema y la imagen de Docker se prueban, se publican y se comprueban solos; el paquete de Microsoft Store se sube a mano ([distribution.md](docs/ia/distribution.md)).

Al participar aceptas el [código de conducta](CODE_OF_CONDUCT.md#español), y tus cambios se publican con la [licencia MIT](LICENSE) del proyecto.
