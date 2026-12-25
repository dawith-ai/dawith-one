FROM node:24-alpine
WORKDIR /app
COPY . .
RUN mkdir /data && chown node /data
ENV HOST=0.0.0.0 DATA_DIR=/data
USER node
VOLUME /data
EXPOSE 4300
CMD ["node", "--disable-warning=ExperimentalWarning", "server.mjs"]
