"""Writes the Docker files of a team repo from one template. Used for garage-vehicles and garage-upkeep, and by templates/domain."""
import os, sys

DOCKERFILE = """# syntax=docker/dockerfile:1
FROM node:24-alpine
WORKDIR /app
RUN --mount=type=secret,id=extra_ca,required=false \\
  { cat /etc/ssl/certs/ca-certificates.crt 2>/dev/null || true; } > /usr/local/share/node-ca.pem \\
  && if [ -s /run/secrets/extra_ca ]; then cat /run/secrets/extra_ca >> /usr/local/share/node-ca.pem; fi
ENV NODE_EXTRA_CA_CERTS=/usr/local/share/node-ca.pem
COPY package.json package-lock.json ./
COPY vendor ./vendor
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx tsc -p tsconfig.json
ENV NODE_ENV=production
USER node
"""

COMPOSE = """name: garage

services:
  NAME-service:
    build: { context: ., secrets: [NAME_ca] }
    image: garage-NAME
    command: node dist/service/src/server.js
    environment: { PORT: "SPORT", INTERNAL_SECRET: "${INTERNAL_SECRET:-local-internal-secret}", NHTSA_OFFLINE: "${NHTSA_OFFLINE:-0}", NHTSA_DOWN: "${NHTSA_DOWN:-0}" }
    ports: ["127.0.0.1:SPORT:SPORT"]
    networks: [NAME-private]
    healthcheck: { test: "wget -qO /dev/null http://127.0.0.1:SPORT/health", interval: 4s, start_period: 10s }

  NAME-graph:
    image: garage-NAME
    pull_policy: never
    command: node dist/graph/src/server.js
    environment: { PORT: "GPORT", IDENTITY_JWKS_URL: "http://identity:5430/jwks.json", NAME_SERVICE_URL: "http://NAME-service:SPORT", INTERNAL_SECRET: "${INTERNAL_SECRET:-local-internal-secret}" }
    ports: ["127.0.0.1:GPORT:GPORT"]
    networks: [default, NAME-private]
    depends_on: { NAME-service: { condition: service_healthy } }
    healthcheck: { test: "wget -qO /dev/null http://127.0.0.1:GPORT/health", interval: 4s, start_period: 10s }

  # Publishes this team's schema, module files and screens to the registry. It retries until the platform
  # is up and the other teams' schemas are in, because a screen may use a field another team owns.
  NAME-publish:
    image: garage-NAME
    pull_policy: never
    command: sh -c 'for i in $$(seq 1 40); do npx garage publish && exit 0; sleep 4; done; exit 1'
    environment: { GARAGE_SCREENS_URL: "http://screens:5410", GARAGE_IDENTITY_URL: "http://identity:5430", GARAGE_TEAM_SECRET: "${TEAM_SECRET:-local-team-secret}" }
    depends_on: { NAME-graph: { condition: service_healthy } }
    restart: "no"

networks:
  NAME-private:

secrets:
  NAME_ca:
    file: ${NODE_EXTRA_CA_CERTS:-../garage-platform/docker/no-extra-ca}
"""

DEV = """# Live changes: npm run docker:dev. Save a file and the service restarts; save a screen and it is published again.
name: garage

services:
  NAME-service:
    extends: { file: docker-compose.yml, service: NAME-service }
    command: npx tsx watch service/src/server.ts
    environment: { NODE_ENV: development }
    develop: { watch: [{ action: sync, path: ./service, target: /app/service }] }
  NAME-graph:
    extends: { file: docker-compose.yml, service: NAME-graph }
    user: root
    command: ["sh", "-c", "npx tsc -p tsconfig.json --watch --preserveWatchOutput & exec node --watch dist/graph/src/server.js"]
    environment: { NODE_ENV: development, GARAGE_SCREENS_URL: "http://screens:5410", GARAGE_IDENTITY_URL: "http://identity:5430", GARAGE_TEAM_SECRET: "${TEAM_SECRET:-local-team-secret}" }
    develop:
      watch:
        - { action: sync, path: ./graph/src, target: /app/graph/src }
        - { action: sync+exec, path: ./graph/schema.graphql, target: /app/graph/schema.graphql, exec: { command: npx garage publish --live } }
        - { action: sync+exec, path: ./screens, target: /app/screens, exec: { command: npx garage publish --live } }
  NAME-publish:
    extends: { file: docker-compose.yml, service: NAME-publish }

networks:
  NAME-private:

secrets:
  NAME_ca:
    file: ${NODE_EXTRA_CA_CERTS:-../garage-platform/docker/no-extra-ca}
"""

def write(root, name, sport, gport):
    os.makedirs(root, exist_ok=True)
    with open(os.path.join(root, 'Dockerfile'), 'w', newline='\n') as f: f.write(DOCKERFILE)
    with open(os.path.join(root, 'docker-compose.yml'), 'w', newline='\n') as f:
        f.write(COMPOSE.replace('NAME_SERVICE_URL', name.upper() + '_SERVICE_URL').replace('NAME', name).replace('SPORT', str(sport)).replace('GPORT', str(gport)))
    with open(os.path.join(root, 'docker-compose.dev.yml'), 'w', newline='\n') as f:
        f.write(DEV.replace('NAME_ca', name + '_ca').replace('NAME', name))
    with open(os.path.join(root, '.dockerignore'), 'w', newline='\n') as f: f.write('node_modules\ndist\n.git\n.data\n.env\n')
    with open(os.path.join(root, '.gitignore'), 'w', newline='\n') as f: f.write('node_modules/\ndist/\n.data/\n.env\n*_key*\n')

if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '--one':
        write(sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5]))
        sys.exit(0)
    base = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
    write(os.path.join(base, 'garage-vehicles'), 'vehicles', 5510, 5500)
    write(os.path.join(base, 'garage-upkeep'), 'upkeep', 5610, 5600)
    print('domain files written')
