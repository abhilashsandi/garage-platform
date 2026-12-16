# syntax=docker/dockerfile:1
FROM node:24-alpine AS build
WORKDIR /repo
RUN --mount=type=secret,id=extra_ca,required=false \
  { cat /etc/ssl/certs/ca-certificates.crt 2>/dev/null || true; } > /usr/local/share/node-ca.pem \
  && if [ -s /run/secrets/extra_ca ]; then cat /run/secrets/extra_ca >> /usr/local/share/node-ca.pem; fi
ENV NODE_EXTRA_CA_CERTS=/usr/local/share/node-ca.pem
RUN npm install -g pnpm@12.26.0
COPY . .
RUN pnpm install --frozen-lockfile --filter "@garage/mobile..." \
  && pnpm --filter @garage/design-tokens --filter @garage/screen-schema --filter @garage/renderer run build
# The browser asks the gateway and the sign-in service at these addresses: the ones the person types.
ENV EXPO_PUBLIC_GATEWAY_URL=http://127.0.0.1:5400/graphql EXPO_PUBLIC_IDENTITY_URL=http://127.0.0.1:5430
RUN cd apps/mobile && node scripts/export-web.mjs dist-web

FROM node:24-alpine
WORKDIR /app
COPY --from=build /repo/apps/mobile/dist-web ./dist-web
COPY apps/mobile/scripts/serve.mjs ./serve.mjs
USER node
CMD ["node", "serve.mjs", "dist-web"]
