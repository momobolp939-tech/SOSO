FROM node:22-alpine

WORKDIR /app

# Copy package files first for better layer caching
COPY package.json package-lock.json ./
COPY server/package.json ./server/
COPY web/package.json ./web/

# Install all dependencies (root + workspaces)
RUN npm install

# Copy source code
COPY server/ ./server/
COPY web/ ./web/

# Build the React frontend
RUN npm --workspace web run build

# Expose the backend port
EXPOSE 4010

# Start the server (serves both API and frontend)
CMD ["npm", "start"]
