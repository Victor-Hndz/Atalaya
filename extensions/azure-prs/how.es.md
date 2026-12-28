1. Instala [az](https://learn.microsoft.com/es-es/cli/azure/install-azure-cli), la herramienta de Azure, con su extensión `azure-devops`, e inicia sesión con `az login`.
2. Actívala y, en sus ajustes, pon tu organización y tus proyectos. En un tablero compartido solo se lee de esos proyectos, y cada persona lee con su propia sesión: a los demás les llega qué hay enlazado, los avances y los bloqueos, no lo que tú lees.

**Buscar en Azure** trae tus pull requests activas y tus work items abiertos para enlazarlos o crear su tarjeta. Las tarjetas enlazadas avanzan solas y se bloquean, con el motivo, si hay conflictos, una política la rechaza o falla un despliegue. Avanzan una vez por cada cambio de su pull request: si devuelves una a otra columna, ahí se queda hasta el cambio siguiente. Nunca escribe nada en Azure.

En un tablero compartido puedes marcar **Solo para mí** en sus ajustes: ves cómo va lo enlazado, pero no mueve ni bloquea tarjetas. Lo que enlaces tú sí lo ven todos.
