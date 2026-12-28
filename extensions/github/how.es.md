1. Instala [gh](https://cli.github.com), la herramienta de GitHub, e inicia sesión una vez con `gh auth login`.
2. Actívala y elige el repositorio.
3. Pon el id de la tarjeta, como `T-12`, en la rama o en el título de la pull request. Se enlazan solas.

También se enlazan solas si la rama es la que la tarjeta tiene apuntada con la extensión Git. A mano, escribe `#5` en la tarjeta: es la única vía para las pull requests de un fork.

Al abrirse la pull request, la tarjeta pasa a la columna con el rol «in-review», si la hay; al fusionarse, a «hecho». Solo avanza, nunca retrocede. Si falla la CI o hay conflictos, la tarjeta se bloquea con el motivo y se desbloquea sola. Nunca escribe nada en GitHub.

En **Versiones**, dentro del botón GitHub, ves qué pull requests y qué tarjetas salieron en cada etiqueta de git con un número de versión, como `v1.2.0`, y qué está sin publicar. Para preparar la próxima, pon su número como etiqueta en las tarjetas: verás cuántas faltan y, cuando salga, cuáles se quedaron fuera. Las etiquetas de prueba, como `v1.2.0-rc.1`, no cuentan.

En un tablero compartido puedes marcar **Solo para mí** en sus ajustes: lo ves tú, y en las tarjetas de los demás no cambia nada.
