1. Have [Docker](https://www.docker.com) running and turn the extension on.
2. Press "Environments", at the top of the board, and create one: for tests, which you can empty, or to work apart.
3. Open it from there. A strip with its name always reminds you which one you are in.

Each environment has its own data: nothing you do in one changes the others. You can have several running at once, also with your usual Atalaya. "Copy this board there" and "Bring a copy here" create a new board; they never change one that is already there.

A backup is a whole data folder. To open it: `node app/launch.js --data <folder>`. To open an environment without the page: `node app/launch.js --docker <name>`.

Inside Docker there is no `gh` or `az`, AI apps are connected by copying a text and there is no shortcut.
