FROM node:22.16.0-bookworm-slim
WORKDIR /workspace
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npx prisma generate
RUN mkdir -p /workspace/private-data /workspace/.next && chmod 700 /workspace/private-data && chown node:node /workspace/private-data /workspace/.next
USER node
