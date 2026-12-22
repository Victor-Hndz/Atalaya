# Atalaya en un contenedor. Se usa con compose.yaml, que publica el puerto solo en este equipo.
# Sin RUN: la imagen de arm64 se crea en cualquier equipo sin emular nada.
# La imagen de Node va fijada por su resumen, para que siempre sea la misma: Dependabot propone la nueva cada semana.
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
WORKDIR /app
COPY package.json LICENSE ./
COPY app ./app
COPY core ./core
COPY extensions ./extensions
COPY mcp ./mcp
COPY docs/ia ./docs/ia
COPY docs/releases ./docs/releases
USER node
# Los datos van a /home/node/.atalaya. El volumen se monta en la carpeta personal, que ya es del usuario node.
VOLUME /home/node
EXPOSE 6431
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=1s CMD ["node", "-e", "fetch('http://127.0.0.1:6431/api/app').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "core/server.js", "--container"]
