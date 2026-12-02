#!/usr/bin/env bash
# =====================================================================
# DynMapSI : sonde de découverte pour Linux (Ubuntu, Debian, RHEL…)
# ---------------------------------------------------------------------
# Envoie à DynMapSI ce que voit le serveur : nom, IP, système, capacité
# (cœurs, mémoire, disque), paquets installés, ports en écoute et
# connexions établies. Rien n'entre directement dans le référentiel :
# tout arrive dans « Découverte », à qualifier par la DSI.
# Lecture seule : la sonde ne modifie rien sur le serveur.
#
# Usage :   sudo ./sonde-linux.sh https://dynmapsi.dyneff.fr <PROBE_TOKEN>
# Options : INSECURE=1 (certificat interne pas encore approuvé), DRY_RUN=1 (affiche sans envoyer)
# Prérequis : python3 et curl (présents par défaut sur Ubuntu)
# =====================================================================
set -euo pipefail
URL="${1:?Adresse de DynMapSI attendue, ex. https://dynmapsi.dyneff.fr}"
TOKEN="${2:?Jeton PROBE_TOKEN attendu}"

export SONDE_VIRT="$(systemd-detect-virt 2>/dev/null || echo none)"
BODY="$(python3 - <<'PY'
import json, os, re, socket, subprocess, shutil
def run(cmd):
    try: return subprocess.run(cmd, capture_output=True, text=True, timeout=60).stdout
    except Exception: return ""
fqdn = socket.getfqdn().lower()
ip = ""
for line in run(["hostname", "-I"]).split():
    if not line.startswith(("127.", "172.17.", "169.254.")) and ":" not in line: ip = line; break
osname = ""
if os.path.exists("/etc/os-release"):
    for l in open("/etc/os-release"):
        if l.startswith("PRETTY_NAME="): osname = l.split("=", 1)[1].strip().strip('"')
virt = os.environ.get("SONDE_VIRT", "none") != "none"
cores = os.cpu_count() or 0
if not virt:
    out = run(["lscpu", "-p=CORE,SOCKET"])
    phys = {l for l in out.splitlines() if l and not l.startswith("#")}
    cores = len(phys) or cores
mem = 0
for l in open("/proc/meminfo"):
    if l.startswith("MemTotal:"): mem = int(l.split()[1]) / 1024 / 1024
# Disques locaux uniquement, chaque périphérique compté une fois (pas les montages réseau ni les doublons)
disk, seen_dev = 0, set()
for l in run(["df", "-k", "-l", "--output=source,size", "-x", "tmpfs", "-x", "devtmpfs", "-x", "overlay", "-x", "squashfs"]).splitlines()[1:]:
    p = l.split()
    if len(p) == 2 and p[0].startswith("/dev/") and p[1].isdigit() and p[0] not in seen_dev:
        seen_dev.add(p[0]); disk += int(p[1]) / 1024 / 1024
software = []
if shutil.which("dpkg-query"):
    for l in run(["dpkg-query", "-W", "-f=${Package}\t${Version}\t${Maintainer}\n"]).splitlines():
        p = l.split("\t")
        if len(p) >= 2: software.append({"name": p[0], "version": p[1], "publisher": p[2] if len(p) > 2 else None})
elif shutil.which("rpm"):
    for l in run(["rpm", "-qa", "--qf", "%{NAME}\t%{VERSION}\t%{VENDOR}\n"]).splitlines():
        p = l.split("\t")
        if len(p) >= 2: software.append({"name": p[0], "version": p[1], "publisher": p[2] if len(p) > 2 else None})
# Les paquets système sont très nombreux : on garde ceux qui ne sont pas des bibliothèques
software = [s for s in software if not re.match(r"^(lib|python3-|perl-|fonts-|linux-(headers|modules|image)|gir1|x11-|xserver-)", s["name"])][:800]
def procname(s):
    m = re.search(r'users:\(\("([^"]+)"', s)
    return m.group(1) if m else None
listening, seen = [], set()
for l in run(["ss", "-Htlnp"]).splitlines():
    p = l.split()
    if len(p) < 4: continue
    addr = p[3]; port = addr.rsplit(":", 1)[-1]
    if addr.startswith(("127.", "[::1]")) or not port.isdigit() or port in seen: continue
    seen.add(port); listening.append({"port": int(port), "process": procname(l)})
connections, seen = [], set()
for l in run(["ss", "-Htnp", "state", "established"]).splitlines():
    p = l.split()
    if len(p) < 4: continue
    remote = p[3]; host, _, port = remote.rpartition(":")
    host = host.strip("[]")
    if not port.isdigit() or host.startswith(("127.", "::1")) or int(port) >= 49152 or (host, port) in seen: continue
    seen.add((host, port)); connections.append({"remote": host, "port": int(port), "process": procname(l)})
print(json.dumps({"hostname": fqdn, "ip": ip, "os": osname, "virtual": virt, "cpuCores": cores, "ramGb": round(mem, 1), "diskGb": round(disk), "software": software, "listening": listening, "connections": connections}))
PY
)"

if [ "${DRY_RUN:-0}" = "1" ]; then echo "$BODY"; exit 0; fi
CURL_OPTS=(-fsS --max-time 60)
[ "${INSECURE:-0}" = "1" ] && CURL_OPTS+=(-k)
RESP="$(curl "${CURL_OPTS[@]}" -X POST "${URL%/}/api/probe" -H "Authorization: Bearer ${TOKEN}" -H "Content-Type: application/json" --data-binary "$BODY")"
echo "DynMapSI : ${RESP}"
