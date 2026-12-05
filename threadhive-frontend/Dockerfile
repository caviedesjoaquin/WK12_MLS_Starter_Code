# ThreadHive frontend: build with Vite, serve static files with nginx on port 3000.
# VITE_API_BASE_URL is inlined at build time, so pass the backend URL as a build arg:
#   docker build --build-arg VITE_API_BASE_URL=https://api.example.com/api -t threadhive-frontend .

# ---- Build stage ----
FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG VITE_API_BASE_URL=http://localhost:8080/api
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

RUN npm run build

# ---- Serve stage ----
FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 3000

CMD ["nginx", "-g", "daemon off;"]
