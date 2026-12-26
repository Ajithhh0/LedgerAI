#!/bin/sh
# Builds LedgerAI on this computer and runs it on a server that is too small to build it.
#   ./deploy.sh ubuntu@203.0.113.7
# The server needs only Docker and your SSH key.
set -eu
cd "$(dirname "$0")"
server=${1:?Which server? For example: ./deploy.sh ubuntu@203.0.113.7}

case "$(ssh "$server" uname -m)" in
  x86_64) arch=amd64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) echo "That server's processor isn't supported." >&2; exit 1 ;;
esac

echo "Building for $arch."
for part in api web; do
  docker build --quiet --platform "linux/$arch" -f "apps/$part/Dockerfile" -t "ledgerai-$part:$arch" . >/dev/null
done

echo "Sending it to $server."
ssh "$server" 'mkdir -p ledgerai/docker'
scp -q server.sh compose.server.yaml "$server:ledgerai/"
scp -q docker/backup.sh "$server:ledgerai/docker/"
docker save "ledgerai-api:$arch" "ledgerai-web:$arch" | gzip -1 | ssh "$server" 'gunzip | docker load'
ssh "$server" "docker tag ledgerai-api:$arch ledgerai-api && docker tag ledgerai-web:$arch ledgerai-web"

ssh "$server" 'cd ledgerai && ./server.sh start && docker image prune -f >/dev/null'
