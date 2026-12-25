# Dockhand staging backup and recovery

Run from an independent SSH session on the Docker host. Plan downtime. Keep a provider console and a second SSH session available. If SSH depends on a container in the plan, establish an independent connection first. Pause auto-updaters, scheduled jobs and Git reconciliation. Never paste inspection JSON, secrets, dumps or environment files into chat.

## 1. Inventory the host

From your workstation use `ssh -t admin@YOUR_HOST`. On the server run:

```bash
sudo -i
umask 077
docker context inspect --format '{{.Endpoints.docker.Host}}'
docker info --format '{{.Architecture}} {{.DockerRootDir}}'
docker compose ls -a
docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
for c in $(docker ps -q); do
  docker inspect -f '{{.Name}} {{index .Config.Labels "com.docker.compose.project.working_dir"}} {{index .Config.Labels "com.docker.compose.project.config_files"}}{{range .Mounts}}{{println}}{{.Type}} {{.Source}} -> {{.Destination}}{{end}}' "$c"
done
df -h /var/backups /var/lib/docker
command -v python3 tar sha256sum gzip gpg
tar --version
```

The helper assumes Linux, Bash, GNU tar, Python 3, local rootful Docker at /var/run/docker.sock and standard local filesystems. Only use these staging builds on linux/amd64. Identify actual service names, host paths, database engines and all writers. Dockhand can store stack files and credentials in its own volume, or in external PostgreSQL. Compose labels may refer to paths inside Dockhand. Translate them to host paths using the mount list. Check external Git repositories, override files, secrets, encryption keys, TLS/reverse proxy configuration, systemd units, storage and scheduled tasks. Record the prior Compose definitions and exact image strings separately in your password manager.

For each application, replace the name in this example. Inspect values privately if necessary.

```bash
C=aiometadata
docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$C" | cut -d= -f1 | sort
docker inspect -f '{{.Image}}' "$C"
docker image inspect "$(docker inspect -f '{{.Image}}' "$C")" -f '{{json .RepoDigests}}'
docker diff "$C" | less
docker volume ls
docker network ls
```

For each database check its version, persistence and mount coverage. Examples for conventional containers:

```bash
docker exec postgres sh -ec 'psql -U "${POSTGRES_USER:-postgres}" -d postgres -Atc "show data_directory; show server_version;"'
docker exec redis sh -ec 'if [ -n "${REDIS_PASSWORD:-}" ]; then export REDISCLI_AUTH="$REDIS_PASSWORD"; fi; redis-cli INFO server | grep redis_version; redis-cli CONFIG GET dir dbfilename appendonly appenddirname'
```

Confirm Redis 8+ for the reviewed metadata dev base. Confirm PostgreSQL data, WAL and tablespaces, Redis RDB/AOF and SQLite directories including WAL/SHM are on persistent mounts. If critical data exists only in a container writable layer, stop here. A recreate would lose it. Copy it after quiescing all writers and establish persistence before any deployment. Never assume a cache is disposable.

**Scope limits.** The script archives every listed mount except the Docker socket and tmpfs. Review large media libraries, shared mounts, nested mounts, network storage, symlinks and external secrets. Do not archive live Docker engine internals. Do not use this script unchanged with rootless/remote Docker, external DBs, Redis ACL/TLS, managed storage, volume plugins, shared writers or credentials unavailable to the container commands. Arrange provider snapshots or service-specific consistent backups first. For an external PostgreSQL database, for example, pause writers, use a protected pgpass file, and run:

```bash
install -d -m 700 /root/external-db
PGHOST=DBHOST PGUSER=DBADMIN pg_dump -Fc -d DBNAME -f /root/external-db/app.dump
pg_restore --list /root/external-db/app.dump >/dev/null
PGHOST=DBHOST PGUSER=DBADMIN pg_dumpall --globals-only -f /root/external-db/globals.sql
```

Include /root/external-db in the plan. A managed service may need its own role export. Use its snapshot and recovery tools for external Redis. Do not stop shared services without a coordinated maintenance window.

## 2. Prepare and run a cold backup

Download backup.sh and plan.example from this directory at the same reviewed revision. Run as root in a private directory. Verify checksums against the trusted copy. Review the script before running it. The plan is sourced as root, so only use your own root-owned file.

```bash
install -d -m 700 /root/aio-recovery
cd /root/aio-recovery
install -m 600 plan.example plan
nano plan
bash -n plan
bash -n backup.sh
less backup.sh
```

Replace every example. Use actual container names. Include Dockhand in managers when backing up its local data, every application and worker in apps, and dedicated store containers in stores. Set unused arrays to (). List each PostgreSQL and Redis container again in its respective dump array. SQLite lives in the mounted directories and needs no database container. Use absolute host paths for Compose directories, secrets, .env and any additional files. Keep the backup destination outside every archived path. Confirm enough free space for image archives, SQL exports and cold copies.

```bash
bash backup.sh /root/aio-recovery/plan
```

At BACKUP review paths relative to /. At STOP use a second root shell to inspect the printed directory, especially *.diff and images.tsv. Verify the planned mounts against each actual service and abort if incomplete. The script saves the exact running image IDs under local recovery tags, stops managers and apps, exports local PostgreSQL, asks Redis to SAVE, stops stores and archives files. It attempts to restart containers in reverse order on exit. A power loss or kill can interrupt this. Inspect service readiness manually. If any step fails, do not deploy. To restart after interruption, start the original stores first and wait for readiness, then apps and managers.

```bash
B=/var/backups/aio/REPLACE_WITH_TIMESTAMP
cd "$B"
sha256sum -c SHA256SUMS
cat images.tsv
less paths.txt
less archive.txt
docker ps -a --format 'table {{.Names}}\t{{.Status}}'
```

Check archives for the actual database files, secrets and stack files. Check application login, profiles, history and catalog access. Restart unhealthy apps once dependencies are ready. A checksum verifies the copy only. Rehearse restoration on an isolated VM before deployment.

## 3. Encrypt and verify off-host

Keep the passphrase outside the VPS. In the same root shell:

```bash
set -o pipefail
export GPG_TTY=$(tty)
S=$(basename "$B")
OUT="/var/backups/aio/$S.tar.gpg"
tar -C /var/backups/aio -cf - "$S" | gpg --symmetric --cipher-algo AES256 --output "$OUT"
gpg --decrypt "$OUT" | tar -tf - >/dev/null
cd /var/backups/aio
sha256sum "$S.tar.gpg" > "$S.tar.gpg.sha256"
```

From a trusted Linux workstation with SSH access, substitute the same timestamp. Use sudo with a TTY only for interactive commands. For file transfer, stage encrypted files in your SSH user's home. On the server as root:

```bash
U=REPLACE_WITH_SSH_LOGIN
H=$(getent passwd "$U" | cut -d: -f6)
test -n "$H" && install -o "$U" -m 600 "$OUT" "$OUT.sha256" "$H/"
```

On the workstation:

```bash
umask 077
mkdir -p ~/aio-vault && cd ~/aio-vault
S=REPLACE_WITH_TIMESTAMP
scp "admin@YOUR_HOST:$S.tar.gpg" "admin@YOUR_HOST:$S.tar.gpg.sha256" .
sha256sum -c "$S.tar.gpg.sha256"
set -o pipefail
gpg --decrypt "$S.tar.gpg" | tar -tf - >/dev/null
```

Compare the hash with the server separately. Store a second encrypted copy in independent storage with retention or object lock. The server-side unencrypted working directory contains all secrets. Restrict access and apply your retention policy after recovery testing.

## 4. Rehearse and deploy

On an isolated clone with outbound integrations disabled, verify the exact old image, then staging, then the old image again on the same data without restoring anything. Check startup logs for migrations and validate users, watch history, pinned shows, metadata, searches and playback settings. If rollback needs data repair or configuration edits, stop. Do not upgrade Redis or a database as part of this switch.

```bash
docker pull ghcr.io/peden88/aiostreams:staging
docker pull ghcr.io/peden88/aiometadata:staging
for n in aiostreams aiometadata; do
  docker image inspect "ghcr.io/peden88/$n:staging" -f '{{.Architecture}} {{json .RepoDigests}} {{index .Config.Labels "org.opencontainers.image.revision"}}'
done
```

If a package is private, use a read-only GHCR registry credential with read:packages and package access in Dockhand. A shell login alone may not authenticate Dockhand. For the CLI use `read -rsp 'GHCR token: ' TOKEN; echo; printf '%s' "$TOKEN" | docker login ghcr.io -u peden88 --password-stdin; unset TOKEN`. Do not put credentials in Compose.

In Dockhand edit only the existing service image. Prefer the inspected repo@sha256 digest for reproducibility. Deploy AIOStreams alone first. Confirm health and legacy metadata compatibility. Then switch AIOMetadata and recheck. Leave mounts, environment, networks, service names, replicas and database images unchanged. Do not remove volumes or recreate the whole stack unnecessarily.

```bash
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
docker logs --since 10m --tail 100 aiostreams
docker logs --since 10m --tail 100 aiometadata
docker exec aiostreams /nodejs/bin/node /app/scripts/healthcheck.js
docker exec aiometadata node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3232)+'/health/ready').then(r=>{console.log(r.status);process.exitCode=r.ok?0:1})"
```

Use the real names and configured ports. Logs can contain secrets. Confirm the new date only for films with a TMDB digital release. Old cached records may need to expire.

## 5. Normal rollback

Change only the affected image in Dockhand to its original digest from images.tsv and redeploy. If reverting both, reverse deployment order. Verify health and data again. Avoid floating nightly/dev tags because they may have moved. If the digest is unavailable, load the saved local tags and disable forced pulling for local images.

```bash
cd "$B"
sha256sum -c SHA256SUMS
docker image load -i images.tar.gz
cat images.tsv
```

Use the matching aio-recovery/... tag in Dockhand. Do not restore old data for a routine rollback.

## 6. Disaster recovery on a clean replacement host

Use a fresh, isolated host with compatible Docker, Compose, architecture, UID mapping and storage. Never unpack over a running host. Transfer the encrypted files, verify the checksum, then as root:

```bash
umask 077
set -eo pipefail
S=REPLACE_WITH_TIMESTAMP
sha256sum -c "$S.tar.gpg.sha256"
install -d -m 700 /root/aio-restore
gpg --decrypt "$S.tar.gpg" | tar -xf - -C /root/aio-restore
cd "/root/aio-restore/$S"
sha256sum -c SHA256SUMS
docker image load -i images.tar.gz
cat images.tsv paths.txt
install -d -m 700 /root/aio-restore/files
tar --acls --xattrs --numeric-owner -xzpf state.tar.gz -C /root/aio-restore/files
python3 - <<'PY'
import json
for c in json.load(open('containers.json')):
 for m in c['Mounts']:
  print(c['Name'],m.get('Name','bind'),m['Source'],m['Destination'])
PY
```

Map each extracted path to its intended location. Recreate external networks and volumes from the recorded Compose definitions. For ordinary Docker local named volumes only, repeat for each empty destination:

```bash
V=ORIGINAL_VOLUME_NAME
OLD=var/lib/docker/volumes/ORIGINAL_VOLUME_NAME/_data
docker volume create "$V"
DEST=$(docker volume inspect -f '{{.Mountpoint}}' "$V")
test -d "/root/aio-restore/files/$OLD"
test -z "$(ls -A "$DEST")"
cp -a "/root/aio-restore/files/$OLD/." "$DEST/"
```

For each bind mount and Compose directory on the fresh host use its actual path, for example:

```bash
P=/opt/stacks/aiostreams
test ! -e "$P"
mkdir -p "$(dirname "$P")"
cp -a "/root/aio-restore/files$P" "$P"
```

Restore the original keys and environment, then use the old pinned images. Start the original database engine versions first. For a file-backed restore keep the entire cold data directory together. Do not import SQL over an already restored PostgreSQL data directory. For a separate logical restore use a clean cluster and review role creation statements in the dump before using psql. Recreate any external infrastructure separately.

```bash
cd /PATH/TO/RESTORED/STACK
docker compose config --quiet
docker compose up -d --no-deps DATABASE_SERVICE REDIS_SERVICE
docker compose ps
# Wait for healthy dependencies before continuing.
docker compose up -d --no-deps APP_SERVICE
```

Replace service names with Compose service keys. Repeat for separate projects using the original project name, files and env-file options. Restore Dockhand from its own Compose and data, verify stack ownership, then re-enable routing and background jobs only after validation. Keep the failed host isolated until the recovered data is confirmed. A disaster restore loses writes newer than the recovery point.
