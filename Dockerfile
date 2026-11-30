# Any container host works (Koyeb, Hugging Face Spaces, Fly, a VPS): the image serves the
# bundled client and the WebSocket game server on $PORT.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY shared ./shared
COPY server ./server
COPY client ./client
COPY scripts ./scripts
RUN npm run build:web

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY shared ./shared
COPY server ./server
COPY --from=build /app/dist/web ./dist/web
EXPOSE 8080
CMD ["node", "server/index.js"]
