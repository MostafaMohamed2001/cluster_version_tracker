FROM node:22-bookworm-slim

ARG TARGETARCH
ARG KUBECTL_VERSION=stable

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl openssl \
  && rm -rf /var/lib/apt/lists/* \
  && case "$TARGETARCH" in amd64|arm64) ;; *) echo "Unsupported architecture: $TARGETARCH" >&2; exit 1 ;; esac \
  && version="$KUBECTL_VERSION" \
  && if [ "$version" = "stable" ]; then version="$(curl -fsSL https://dl.k8s.io/release/stable.txt)"; fi \
  && curl -fsSLo /usr/local/bin/kubectl "https://dl.k8s.io/release/${version}/bin/linux/${TARGETARCH}/kubectl" \
  && curl -fsSLo /tmp/kubectl.sha256 "https://dl.k8s.io/release/${version}/bin/linux/${TARGETARCH}/kubectl.sha256" \
  && echo "$(cat /tmp/kubectl.sha256)  /usr/local/bin/kubectl" | sha256sum --check \
  && chmod 0755 /usr/local/bin/kubectl \
  && rm /tmp/kubectl.sha256

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
RUN npx prisma generate

COPY . .
RUN npm run build \
  && chmod 0755 docker/entrypoint.sh \
  && chown -R node:node /app

USER node
EXPOSE 3000
ENTRYPOINT ["/app/docker/entrypoint.sh"]
