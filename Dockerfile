FROM node:20-alpine

WORKDIR /app

# Install dependencies
COPY package*.json ./
RUN npm ci --only=production || npm install

# Copy source
COPY . .

# Build TypeScript
RUN npm run build 2>/dev/null || true

# Create uploads directory
RUN mkdir -p uploads data

EXPOSE 3001

CMD ["npm", "start"]
