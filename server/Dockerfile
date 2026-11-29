FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node *.cjs admin.html admin.js admin.css ./
RUN mkdir /data && chown node:node /data
ENV MOXIA_DB=/data/moxia.sqlite MOXIA_BIND=0.0.0.0
USER node
EXPOSE 8080
CMD ["node", "main.cjs", "serve"]
