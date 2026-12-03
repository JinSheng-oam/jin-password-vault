FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node public/release-update.js public/
COPY --chown=node:node server/*.cjs server/admin.html server/admin.js server/admin.css server/
RUN mkdir /data && chown node:node /data
ENV MOXIA_DB=/data/moxia.sqlite MOXIA_BIND=0.0.0.0
USER node
EXPOSE 8080
WORKDIR /app/server
CMD ["node", "main.cjs", "serve"]
