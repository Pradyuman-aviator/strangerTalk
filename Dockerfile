FROM node:26-alpine AS web
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages ./packages
COPY apps ./apps
# Without scripts, a poisoned package cannot run anything here just by being installed.
RUN npm ci --ignore-scripts --no-audit --no-fund && npm run build -w @strangertalk/web

FROM golang:1.27.5-alpine AS server
WORKDIR /src
COPY apps/server/go.mod apps/server/go.sum ./
RUN go mod download
COPY apps/server ./
COPY --from=web /src/apps/web/dist ./internal/site/dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags=-s -o /out/server ./cmd/server && mkdir /out/data

# One file, no shell, not root.
FROM gcr.io/distroless/static:nonroot
COPY --from=server /out/server /server
COPY --from=server --chown=nonroot:nonroot /out/data /data
ENV PORT=8080 GOMEMLIMIT=400MiB
EXPOSE 8080
ENTRYPOINT ["/server", "-ip-header", "CF-Connecting-IP", "-data", "/data"]
