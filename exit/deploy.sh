#!/usr/bin/env bash
# Deploys one exit Worker per region in regions.txt, pinned there with a placement hint.
# Usage: EXIT_TOKEN=<random secret> ZONE=example.com ./deploy.sh
# Then on the main Worker set: EXIT_BASE=https://example.com/_x/  EXITS=<ids, comma separated>  and the EXIT_TOKEN secret.
set -euo pipefail
: "${EXIT_TOKEN:?set EXIT_TOKEN}" "${ZONE:?set ZONE}"
cd "$(dirname "$0")"; ids=()
while read -r r; do
  [ -z "$r" ] && continue
  id=${r/:/-}; d=$(mktemp -d); cp exit.js "$d/"
  cat > "$d/wrangler.json" <<J
{"name":"nx-$id","main":"exit.js","compatibility_date":"2026-12-01","placement":{"region":"$r"},"workers_dev":false,"preview_urls":false,
 "vars":{"EXIT_TOKEN":"$EXIT_TOKEN"},"routes":[{"pattern":"$ZONE/_x/$id/*","zone_name":"$ZONE"}]}
J
  (cd "$d" && npx -y wrangler@4 deploy >/dev/null && echo "deployed $id") ; ids+=("$id"); rm -rf "$d"
done < regions.txt
echo; echo "EXITS=$(IFS=,; echo "${ids[*]}")"
echo "Check one: curl \"https://$ZONE/_x/${ids[0]}/whoami?k=\$EXIT_TOKEN\""
