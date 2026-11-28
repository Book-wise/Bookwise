#!/usr/bin/env bash
set -euo pipefail

archive=${1:?usage: deploy-prod.sh ARCHIVE}
host=${PROD_SSH_HOST:?Missing production SSH host}
user=${PROD_SSH_USER:?Missing production SSH user}

[[ ${GITHUB_REF:-} == refs/heads/master ]]
[[ ${GITHUB_SHA:-} =~ ^[0-9a-f]{40}$ ]]
[[ $archive == "bookwise-frontend-${GITHUB_SHA}.tar.gz" ]]
[[ $user == root && $host =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ ]]
sha256sum --check "$archive.sha256"

release="$(date -u +%Y%m%dT%H%M%SZ)-${GITHUB_SHA:0:12}"
checksum=$(sha256sum "$archive" | cut -d ' ' -f 1)
remote_archive="/srv/bookwise/production/incoming/${release}-${archive}"
ssh_options=(-o BatchMode=yes -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes -o ConnectTimeout=15 -i "$HOME/.ssh/id_ed25519")

scp "${ssh_options[@]}" "$archive" "$user@$host:$remote_archive"
ssh "${ssh_options[@]}" "$user@$host" bash -s -- "$release" "$remote_archive" "$checksum" <<'REMOTE'
set -euo pipefail
release=$1
archive=$2
checksum=$3
production=/srv/bookwise/production
base="$production/frontend"
target="$base/releases/$release"
current="$base/current"
next="$base/.current-$release"

[[ $release =~ ^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}$ ]]
[[ $archive =~ ^/srv/bookwise/production/incoming/[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}-bookwise-frontend-[0-9a-f]{40}\.tar\.gz$ ]]
[[ $checksum =~ ^[0-9a-f]{64}$ ]]
[[ $(sha256sum "$archive" | cut -d ' ' -f 1) == "$checksum" ]]

# A GitHub concurrency group is scoped to its repository. Share the server lock.
exec 9>"$production/.deploy.lock"
flock -w 60 9
previous=""
if [[ -L $current ]]; then
  previous=$(readlink -f "$current")
  [[ $previous == "$base/releases/"* && -d $previous ]]
else
  [[ ! -e $current ]]
fi

published=0
vhost=/etc/nginx/sites-enabled/bookwise-prod
https_config=/srv/bookwise/config/nginx/bookwise-prod
acme_config=/srv/bookwise/config/nginx/bookwise-prod-acme
vhost_changed=0

cleanup() {
  local status=$?
  trap - EXIT
  if (( status != 0 )); then
    set +e
    if (( vhost_changed )); then
      ln -sfnT "$old_config" "$vhost" && nginx -t && systemctl reload nginx ||
        echo 'Could not restore the previous Nginx configuration' >&2
    fi
    if (( published )); then
      if [[ -n $previous ]]; then
        ln -sfnT "$previous" "$next" && mv -Tf "$next" "$current" ||
          echo 'Could not restore the previous frontend release' >&2
      else
        rm -f -- "$current"
      fi
    fi
  fi
  rm -f -- "$next" "$archive" || true
  exit "$status"
}
trap cleanup EXIT

old_config=$(readlink -f "$vhost")
[[ $old_config == "$acme_config" || $old_config == "$https_config" ]]
openssl x509 -in /etc/letsencrypt/live/bookwise.cl/fullchain.pem -noout -checkend 0 >/dev/null

mkdir -m 755 "$target"
tar --no-same-owner -xzf "$archive" -C "$target"
test -s "$target/index.html"
ln -s "$target" "$next"
mv -Tf "$next" "$current"
published=1

if [[ $old_config == "$acme_config" ]]; then
  vhost_changed=1
  ln -sfnT "$https_config" "$vhost"
  nginx -t
  systemctl reload nginx
fi

# Reload is asynchronous. Wait for the new vhost and index to be served.
for attempt in {1..10}; do
  if curl --fail --silent --max-time 5 --resolve bookwise.cl:443:127.0.0.1 \
    https://bookwise.cl/ | cmp -s - "$target/index.html"; then
    printf 'Frontend published: %s\n' "$release"
    exit 0
  fi
  if (( attempt < 10 )); then
    sleep 1
  fi
done
echo 'HTTPS did not serve the expected frontend index after publication' >&2
exit 1
REMOTE
