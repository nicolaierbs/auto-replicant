# The Control Room as an app (add-on) in Home Assistant, which builds this image itself. See DOCS.md.
FROM node:26-slim AS base

# DuckDB answers questions about past decisions, such as “why AD4828C7”. Same version as on the Mac, so that the file can move.
FROM base AS duckdb-amd64
ADD --checksum=sha256:b676268be4d39e4e41a904442c9796c9914e645cc085c7505f048f2c992b5eca https://github.com/duckdb/duckdb/releases/download/v2.0.1/duckdb-cli-linux-amd64.tar.gz /tmp/duckdb.tar.gz
FROM base AS duckdb-arm64
ADD --checksum=sha256:84e37891fcc45c887e30220f51a4914995cd8174139e87f8efd311ac83c956a7 https://github.com/duckdb/duckdb/releases/download/v2.0.1/duckdb-cli-linux-arm64.tar.gz /tmp/duckdb.tar.gz
FROM duckdb-${TARGETARCH} AS duckdb
RUN mkdir /tmp/duckdb && tar -xzf /tmp/duckdb.tar.gz -C /tmp/duckdb && install -m 755 "$(find /tmp/duckdb -type f -name duckdb | head -n 1)" /usr/local/bin/duckdb && duckdb --version

FROM base
COPY --from=duckdb /usr/local/bin/duckdb /usr/local/bin/duckdb
WORKDIR /app
COPY LICENSE package.json *.js ./
COPY dashboard ./dashboard
# /data belongs to this app alone and is part of its backups. Only the address of Home Assistant's login gets in.
# Letters for the mailbox may come from user 1000, who signs in over SSH.
# The memory is saved once a minute instead of every few seconds, which is kinder to an SD card.
ENV CONTROL_ROOM_DATA=/data \
    CONTROL_ROOM_IMPORT=/share/control-room \
    CONTROL_ROOM_INGRESS=172.30.32.2 \
    CONTROL_ROOM_PORT=8099 \
    CONTROL_ROOM_HOME=home-assistant \
    CONTROL_ROOM_SAVE_SECONDS=60 \
    CONTROL_ROOM_MAILBOX=/config \
    CONTROL_ROOM_MAILBOX_USER=1000
CMD ["node", "control.js", "serve"]
