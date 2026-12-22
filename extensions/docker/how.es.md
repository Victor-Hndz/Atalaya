1. Ten [Docker](https://www.docker.com) en marcha y activa la extensión.
2. Pulsa «Entornos», arriba en el tablero, y crea uno: de pruebas, que podrás vaciar, o para trabajar aparte.
3. Ábrelo desde ahí. Una franja con su nombre te recuerda siempre en cuál estás.

Cada entorno tiene sus propios datos: nada de lo que hagas en uno cambia los demás. Puedes tener varios en marcha a la vez, también con tu Atalaya de siempre. «Copiar allí este tablero» y «Traer aquí una copia» crean un tablero nuevo; nunca cambian uno que ya esté.

La copia de seguridad es una carpeta de datos completa. Para abrirla: `node app/launch.js --data <carpeta>`. Para abrir un entorno sin pasar por la página: `node app/launch.js --docker <nombre>`.

Dentro de Docker no están `gh` ni `az`, las IA se conectan copiando un texto y no hay acceso directo.
