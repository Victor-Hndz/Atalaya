1. Instala [gh](https://cli.github.com), la herramienta de GitHub, e inicia sesión una vez con `gh auth login`.
2. Actívala y elige el repositorio.
3. Pon el id de la tarjeta, como `T-12`, en la rama o en el título de la pull request. Se enlazan solas.

También se enlazan solas si la rama es la que la tarjeta tiene apuntada con la extensión Git. A mano, escribe `#5` en la tarjeta, o pega la dirección de la pull request si es de ese repositorio: es la única vía para las de un fork.

Los números se repiten de un tablero a otro. Por eso `T-12` no basta si otro de tus tableros lee el mismo repositorio, ni si el tablero es solo tuyo y la pull request es de otra persona: no se enlaza, y la vista de GitHub te lo dice. Para que no haya dudas, pon un **prefijo** en los ajustes. Con `ATA`, la T-12 se nombra `ATA-12`, y solo así se enlaza sola.

Al abrirse la pull request, la tarjeta pasa a la columna con el rol «in-review», si la hay; al fusionarse, a «hecho». Solo avanza, nunca retrocede. Si falla la CI o hay conflictos, la tarjeta se bloquea con el motivo y se desbloquea sola. Nunca escribe nada en GitHub.

Cada dos minutos se leen las 50 pull requests más nuevas y, aunque sean más antiguas, las que tengas enlazadas con una tarjeta sin terminar.

En **Versiones**, dentro del botón GitHub, ves qué pull requests y qué tarjetas salieron en cada etiqueta de git con un número de versión, como `v1.2.0`, y qué está sin publicar. Para preparar la próxima, pon su número como etiqueta en las tarjetas: verás cuántas faltan y, cuando salga, cuáles se quedaron fuera. Las etiquetas de prueba, como `v1.2.0-rc.1`, no cuentan.

En un tablero compartido puedes marcar **Solo para mí** en sus ajustes: lo ves tú, y en las tarjetas de los demás no cambia nada.
