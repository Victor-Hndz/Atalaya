# Security

[Español](#español)

**Do not open a public issue for a security problem.** Report it privately with [Report a vulnerability](https://github.com/Victor-Hndz/Atalaya/security/advisories/new), in English or Spanish. Say what you did, what happened and which version you use (it is at the bottom of the page). You get an answer within 14 days.

Only the latest version gets security fixes.

**What happens with a report.** We agree with you on when to make it public: once there is a version that fixes it. Then it is published in the notes of that version, in [Releases](https://github.com/Victor-Hndz/Atalaya/releases), with the versions affected and what to do. They name you, if you want. The ones found by the project itself are published there too.

What Atalaya promises, so breaking any of it is a security problem:

- It listens only on `127.0.0.1` and refuses requests with another `Host`. Without the key of the data folder it only says that it is there: another account of the computer or a container cannot read or change your boards.
- A board that comes from someone else, imported or shared, cannot run anything on your computer nor send your sessions anywhere.
- Another web page open in your browser cannot read or change your boards.
- It sends nothing of yours to the internet, and by default it does not go out at all. If you turn on the updates, it asks GitHub for the latest version, and it only installs the file published in this repository. The Azure DevOps and GitHub extensions, if you enable them, read with your own `az` or `gh` session. The hours extension asks festivos.io for the holidays of a town of Spain only when you press the button, and sends only the code of the town.
- It changes the settings of an AI app only when you press the button, and only its own entry.
- It installs an extension or a package only when you accept it, and exactly what you were shown: that commit or, from a folder or a `.zip`, those files. For a private repository it uses your own `gh` session and keeps no credentials. It warns you if the next version is published by someone else. An extension is a program with your permissions: what it does is up to whoever publishes it.
- A shared board is encrypted in the folder: whoever sees it without the invitation cannot read it, nor write anything the others accept. Boards shared by earlier versions are not encrypted, and the page says so.

Out of scope: whoever can already run programs as your user on your computer or manages it; an account of the same computer that takes the port of Atalaya before it starts and waits for you to open that address by hand in the browser; and whoever has both the invitation to a shared board and access to its folder: they can read it whole and, unless it is shared with permissions, change it. Each computer signs what it writes, so passing for someone else shows.

Who takes part in Atalaya, what each one can do and which attacks have been thought of: [security.md](docs/ia/security.md).

## Español

**No abras una incidencia pública para un problema de seguridad.** Avisa en privado con [Report a vulnerability](https://github.com/Victor-Hndz/Atalaya/security/advisories/new), en español o en inglés. Cuenta qué hiciste, qué pasó y qué versión usas (sale al pie de la página). Tendrás respuesta en 14 días como máximo.

Solo la última versión recibe arreglos de seguridad.

**Qué pasa con un aviso.** Acordamos contigo cuándo hacerlo público: cuando haya una versión que lo arregle. Entonces se publica en las novedades de esa versión, en [Releases](https://github.com/Victor-Hndz/Atalaya/releases), con las versiones afectadas y qué hacer. Llevan tu nombre, si quieres. Los que encuentra el propio proyecto se publican también ahí.

Lo que Atalaya promete, así que romperlo es un problema de seguridad:

- Solo escucha en `127.0.0.1` y rechaza las peticiones con otro `Host`. Sin la llave de la carpeta de datos solo dice que está: otra cuenta del equipo o un contenedor no pueden leer ni cambiar tus tableros.
- Un tablero que viene de otra persona, importado o compartido, no puede ejecutar nada en tu equipo ni mandar tus sesiones a ningún sitio.
- Otra página web abierta en tu navegador no puede leer ni cambiar tus tableros.
- No manda nada tuyo a internet y, de entrada, no sale para nada. Si activas las actualizaciones, pregunta a GitHub cuál es la última versión y solo instala el fichero publicado en este repositorio. Las extensiones de Azure DevOps y GitHub, si las activas, leen con tu propia sesión de `az` o `gh`. La de horas pide a festivos.io los festivos de un municipio de España solo cuando pulsas el botón, y solo envía el código del municipio.
- Solo cambia la configuración de una IA cuando pulsas el botón, y solo su propia entrada.
- Solo instala una extensión o un paquete cuando lo aceptas, y justo lo que se te enseñó: ese commit o, desde una carpeta o un `.zip`, esos ficheros. Con un repositorio privado usa tu propia sesión de `gh` y no guarda credenciales. Te avisa si la siguiente versión la publica otra persona. Una extensión es un programa con tus permisos: lo que haga depende de quien la publica.
- Un tablero compartido va cifrado en la carpeta: quien la vea sin la invitación no puede leerlo ni escribir nada que los demás acepten. Los compartidos con versiones anteriores no van cifrados, y la página lo dice.

Queda fuera quien ya puede ejecutar programas con tu usuario en tu equipo o lo administra; una cuenta del mismo equipo que ocupe el puerto de Atalaya antes de que arranque y espere a que abras esa dirección a mano en el navegador; y quien tiene a la vez la invitación a un tablero compartido y acceso a su carpeta: puede leerlo entero y, si no se compartió con permisos, cambiarlo. Cada equipo firma lo que escribe, así que hacerse pasar por otro se nota.

Quién interviene en Atalaya, qué puede hacer cada uno y qué ataques se han pensado: [security.md](docs/ia/security.md), en inglés.
