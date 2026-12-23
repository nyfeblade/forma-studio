FROM node:22-bookworm-slim
WORKDIR /opt/forma
ARG WITH_CHROMIUM=0
RUN if [ "$WITH_CHROMIUM" = "1" ]; then apt-get update && apt-get install -y --no-install-recommends chromium fonts-liberation && rm -rf /var/lib/apt/lists/*; fi
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force && mkdir /data && chown node:node /data
COPY . .
ENV NODE_ENV=production FORMA_TEAM_DIR=/data FORMA_BIND=0.0.0.0 FORMA_PORT=8443
USER node
EXPOSE 8443
ENTRYPOINT ["node", "studio.cjs"]
CMD ["host"]
