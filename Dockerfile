# syntax=docker/dockerfile:1
# One image for every platform service; docker-compose.yml runs it with a different command each time.
FROM node:24-alpine
WORKDIR /repo
ENV NEXT_TELEMETRY_DISABLED=1
# A network that inspects HTTPS (a company proxy): its root certificate comes in as a build secret.
RUN --mount=type=secret,id=extra_ca,required=false \
  { cat /etc/ssl/certs/ca-certificates.crt 2>/dev/null || true; } > /usr/local/share/node-ca.pem \
  && if [ -s /run/secrets/extra_ca ]; then cat /run/secrets/extra_ca >> /usr/local/share/node-ca.pem; fi
ENV NODE_EXTRA_CA_CERTS=/usr/local/share/node-ca.pem
RUN npm install -g pnpm@12.26.0
COPY . .
# The phone app has its own image (apps/mobile/Dockerfile), so its packages stay out of this one.
RUN pnpm install --frozen-lockfile --filter '!@garage/mobile' --filter '!@garage/components-native' \
  && pnpm --filter '!@garage/mobile' --filter '!@garage/components-native' -r run build
ENV NODE_ENV=production
RUN mkdir -p /data && chown node:node /data
USER node
