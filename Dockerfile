FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional
COPY . .
ENV NODE_ENV=production PORT=3000 DATA_DIR=/app/data FFMPEG=ffmpeg FFPROBE=ffprobe
EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
