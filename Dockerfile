# 結（Yui）本番 image。ホストで `npm run build` した .output を linux/amd64 に載せる。
# サーバーは build せず、運ばれた image を動かすだけ。
FROM node:22.23.4-bookworm-slim@sha256:de170b39439eb0e5a3444ad7d60b015614a381e10fecae2e30ec9e735122f38d
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0
ENV YUI_DATA_FILE=/data/yui.json

COPY .output /app/.output
COPY package.json /app/package.json
COPY certs/apple /app/certs/apple
COPY node_modules/@kitepon /app/node_modules/@kitepon
COPY scripts/hosted-metrics.mjs /app/scripts/hosted-metrics.mjs
COPY src/lib/home/lan-udp.ts /app/src/lib/home/lan-udp.ts
COPY src/lib/home/tuya-lan-forward.ts /app/src/lib/home/tuya-lan-forward.ts

# The group id is part of the contract with switchbot-ble (docs/switchbot-ble-contract.md).
RUN groupadd --system --gid 999 yui \
  && useradd --system --uid 1001 --gid 999 --create-home yui \
  && mkdir -p /data \
  && chown yui:yui /data

USER yui
EXPOSE 8080
CMD ["node", ".output/server/index.mjs"]
