FROM node:22-alpine

WORKDIR /app

RUN apk add --no-cache su-exec

COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY . .

COPY docker-entrypoint.sh /usr/local/bin/kidsnet-entrypoint
RUN chmod +x /usr/local/bin/kidsnet-entrypoint

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3131
ENV PUID=1000
ENV PGID=1000

EXPOSE 3131

ENTRYPOINT ["kidsnet-entrypoint"]
CMD ["node", "server.js"]
