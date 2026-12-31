# Builds the app and runs the production server.
#   docker build -t ai-workflow-automation .
#   docker run -p 3000:3000 -v workflow-data:/app/data -e APP_PASSWORD=… -e ANTHROPIC_API_KEY=… ai-workflow-automation

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# The Claude Code binary (about 300 MB) is only for the Claude login on a desktop, which a container
# can't use, so it's left out; Claude nodes in the container sign in with ANTHROPIC_API_KEY.
RUN npm run build && npm prune --omit=dev && rm -rf node_modules/@anthropic-ai/claude-agent-sdk-*

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production \
    # Inside a container the server has to listen on all interfaces to be reachable through -p.
    HOST=0.0.0.0 \
    PORT=3000 \
    # The container is reachable from outside, so HTTP nodes may not call private networks by default.
    HTTP_BLOCK_PRIVATE=1
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY --from=build /app/scripts ./scripts
# Only electron/mcp-stdio.js, which scripts/mcp-stdio.js uses; see .dockerignore.
COPY --from=build /app/electron ./electron
RUN mkdir -p data && chown -R node:node data
USER node
VOLUME /app/data
EXPOSE 3000
CMD ["node", "scripts/start.js"]
