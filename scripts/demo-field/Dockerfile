# The demo field's container: pFMS, fake robots, fake Driver Station laptops
# and a browser. Start it with run.sh, which gives it `--network none`: it can
# reach nothing outside itself, so never a real field.
FROM oven/bun:1.4.4-slim AS bun

FROM node:24-trixie-slim
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN apt-get update && apt-get install -y --no-install-recommends \
      iproute2 iptables iputils-arping iputils-ping fping dnsmasq-base conntrack tcpdump \
      alsa-utils dhcpcd5 curl ffmpeg procps git ca-certificates \
      fonts-roboto fonts-noto-color-emoji fonts-noto-core fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*
# The browser that takes the pictures, kept out of pFMS's own dependencies.
RUN mkdir /shots && cd /shots && npm init -y >/dev/null && npm install playwright@1.60.0 >/dev/null \
    && npx playwright install --with-deps chromium-headless-shell

WORKDIR /app
COPY package.json bun.lock ./
COPY frontend/package.json frontend/
RUN bun install --frozen-lockfile --ignore-scripts
COPY . .
RUN bun run build
# What the field's camera sees.
RUN node scripts/demo-field/film.ts /film
