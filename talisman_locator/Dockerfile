ARG BUILD_FROM
FROM ${BUILD_FROM}

RUN apk add --no-cache nodejs npm

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY defaults ./defaults
COPY calibration ./calibration

# Run node as PID 1 instead of under the base image s6 /init, so the
# Supervisor token and other container env vars reach the process.
ENTRYPOINT ["node", "src/main.js"]
