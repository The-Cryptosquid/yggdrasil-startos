# Yggdrasil from its tagged source, built the way upstream's own
# contrib/docker/Dockerfile.multiarch does, plus the tools the package uses to
# forward and firewall mesh traffic.
FROM --platform=$BUILDPLATFORM golang:1.27.5-alpine3.25 AS build
ARG YGGDRASIL_VERSION
ARG YGGDRASIL_COMMIT
RUN apk add --no-cache git
RUN git clone --depth 1 --branch "v$YGGDRASIL_VERSION" https://github.com/yggdrasil-network/yggdrasil-go /src \
 && test "$(git -C /src rev-parse HEAD)" = "$YGGDRASIL_COMMIT"
WORKDIR /src
ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    PKGNAME=yggdrasil PKGVER=$YGGDRASIL_VERSION ./build

FROM alpine:3.23
RUN apk add --no-cache iproute2 jq nftables socat
COPY --from=build /src/yggdrasil /src/yggdrasilctl /usr/bin/
COPY docker/firewall.nft /etc/yggdrasil-startos/firewall.nft
COPY docker/ygg-firewall docker/ygg-exports /usr/local/bin/
