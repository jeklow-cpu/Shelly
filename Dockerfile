FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
ENV NODE_ENV=production PORT=8080 SHELLY_CONFIG=/config/config.json
EXPOSE 8080
USER node
CMD ["node", "src/server.js"]
