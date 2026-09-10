FROM node:20-alpine

WORKDIR /usr/src/app

COPY package*.json ./

RUN npm ci --only=production

COPY . .

# Create necessary directories for local storage and set permissions
RUN mkdir -p storage/files storage/chunks storage/errors
RUN chown -R node:node /usr/src/app

USER node

EXPOSE 3000

CMD ["node", "src/server.js"]
