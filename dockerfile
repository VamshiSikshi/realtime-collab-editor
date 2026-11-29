FROM node:20-alpine
RUN apk add --no-cache python3 openjdk17-jdk g++

WORKDIR /app
COPY backend/package*.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY backend/ ./

EXPOSE 3000
CMD ["node", "server.js"]