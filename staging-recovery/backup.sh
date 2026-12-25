#!/usr/bin/env bash
# Run only after reviewing the mount inventory and preparing the plan.
set -Eeuo pipefail
umask 077
[[ $EUID == 0 ]] || { echo "Run as root"; exit 1; }
plan=${1:?Provide the absolute path to a trusted root-owned backup plan}
[[ $(stat -Lc %u:%a "$plan") == 0:600 ]] || { echo 'Plan must be root owned and mode 600'; exit 1; }
source "$plan"
: "${apps[0]:?Specify application containers}" "${paths[0]:?Specify the Dockhand/Compose paths}"
all=("${apps[@]}" "${stores[@]}" "${managers[@]}")
stamp=$(date -u +%Y%m%dT%H%M%SZ)
B=/var/backups/aio/$stamp
mkdir -p "$B"
cd "$B"
echo "Backup location $B"
[[ $(docker context inspect --format '{{.Endpoints.docker.Host}}') == unix:///var/run/docker.sock ]] || { echo 'Requires a local rootful Docker engine'; exit 1; }
docker inspect "${all[@]}" > containers.json
docker version > docker-version.txt
printf '%s\n' "${all[@]}" > order.txt
cp "$plan" plan
python3 - <<'PY'
import json,os,sys
items=json.load(open('containers.json'))
paths=set()
for c in items:
 if not c['State']['Running'] or c['HostConfig']['AutoRemove']:sys.exit('Expected persistent running container: '+c['Name'])
 for m in c['Mounts']:
  if m['Type']=='tmpfs':continue
  if m['Type'] not in ['bind','volume'] or (m['Type']=='volume' and m.get('Driver')!='local'):sys.exit('Review nonlocal mount: '+m['Destination'])
  p=m['Source']
  if os.path.realpath(p)=='/run/docker.sock':continue
  paths.add(p)
open('sources','w').writelines(p+'\n' for p in sorted(paths))
PY
printf '%s\n' "${paths[@]}" >> sources
python3 - <<'PY'
import os,sys
roots=[]
for p in sorted(set(open('sources').read().splitlines()),key=len):
 if not p.startswith('/') or not os.path.exists(p) or os.path.islink(p):sys.exit('Check absolute path or symlink '+p)
 p=os.path.realpath(p)
 if p in ['/','/var','/var/lib','/var/lib/docker','/dev','/proc','/sys','/run'] or os.getcwd().startswith(p+'/') or p.startswith(os.getcwd()):sys.exit('Unsafe archive root '+p)
 if not any(p.startswith(r+'/') or p==r for r in roots):roots.append(p)
open('paths.txt','w').writelines(p[1:]+'\n' for p in roots)
PY
cat paths.txt
df -h .
echo 'Check scope, all writers, external backups and free space. This will stop the listed containers.'
read -r -p 'Type BACKUP to proceed: ' answer
[[ $answer == BACKUP ]] || exit 1
tags=()
for c in "${all[@]}"; do
 id=$(docker inspect -f '{{.Image}}' "$c")
 tag="aio-recovery/$(echo "$c"|tr '[:upper:]' '[:lower:]'):${stamp,,}"
 docker image tag "$id" "$tag"
 tags+=("$tag")
 printf '%s\t%s\t%s\t%s\n' "$c" "$tag" "$id" "$(docker image inspect -f '{{json .RepoDigests}}' "$id")" >> images.tsv
 docker diff "$c" > "$c.diff"
done
docker image save "${tags[@]}" | gzip -1 > images.tar.gz
gzip -t images.tar.gz
echo "Review the *.diff files for unmounted persistent data. If any exists, abort and back it up separately."
read -r -p "Type STOP after checking: " answer
[[ $answer == STOP ]] || exit 1
stopped=()
restart() {
 local i failed=0
 for ((i=${#stopped[@]}-1;i>=0;i--)); do
  docker start "${stopped[i]}" || failed=1
 done
 return "$failed"
}
trap restart EXIT
stop_one() {
 stopped+=("$1")
 docker stop -t 120 "$1"
 [[ $(docker inspect -f '{{.State.ExitCode}}' "$1") != 137 ]] || { echo "Forced stop of $1. Check before retrying."; exit 1; }
}
for c in "${managers[@]}" "${apps[@]}"; do stop_one "$c"; done
for c in "${postgres[@]}"; do
 docker exec "$c" sh -ec 'exec pg_dumpall -U "${POSTGRES_USER:-postgres}"' | gzip > "$c.sql.gz"
 gzip -t "$c.sql.gz"
done
for c in "${redis[@]}"; do
 docker exec "$c" sh -ec 'if [ -n "${REDIS_PASSWORD:-}" ]; then export REDISCLI_AUTH="$REDIS_PASSWORD"; fi; redis-cli --raw SAVE' |grep -Fx OK
done
for c in "${stores[@]}"; do stop_one "$c"; done
tar --acls --xattrs --numeric-owner --sparse -C / --verbatim-files-from -T "$B/paths.txt" -czf "$B/state.tar.gz"
trap - EXIT
restart
tar -tzf state.tar.gz > archive.txt
sha256sum -- * > .checksums
mv .checksums SHA256SUMS
sha256sum -c SHA256SUMS
echo "Verified $B. Check service health and encrypt a copy off-host."
