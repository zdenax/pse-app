#!/usr/bin/env bash
# Převezme společné soubory (učebna 3D, obrazovka PC a jejich data) z checkoutu NetLabu. Vyvíjejí se tam.
# Použití: web/scripts/from-netlab.sh <cesta k netlab-web>
# Jen kopíruje, nic nemaže a necommituje; `git diff` pak ukáže, co přibylo. Toto repo je veřejné, projdi ho.
set -euo pipefail

from="${1:?Použití: from-netlab.sh <cesta k netlab-web>}/verze4/web"
[ -d "$from/src/room3d" ] || { echo "Tady NetLab není: $from" >&2; exit 1; }
from=$(cd "$from" && pwd)
cd "$(dirname "$0")/.."

# Složky celé (demo.tsx a mock-backend.ts v src/pc jsou jen zdejší a zůstanou).
folders=(src/room3d src/pc test/room3d test/pc)
files=(
  src/core/{desk-panel,lab-707,lab-pc,rack,rack-moves}.ts
  src/cli/sim/{live-ports,patch-panels,serial}.ts
  test/core/{desk-panel,lab-707,rack}.test.ts
  test/cli/{lab-pc,patch-panels}.test.ts
)

# Neuložené změny by kopie přepsala bez možnosti návratu.
if [ -n "$(git status --porcelain -- "${folders[@]}" "${files[@]}")" ]; then
  echo "Společné soubory mají necommitnuté změny, nejdřív je commitni:" >&2
  git status --short -- "${folders[@]}" "${files[@]}" >&2
  exit 1
fi

for folder in "${folders[@]}"; do cp -R "$from/$folder/." "$folder/"; done
for file in "${files[@]}"; do cp "$from/$file" "$file"; done

git status --short -- "${folders[@]}" "${files[@]}"
npx tsc --noEmit
npx vitest run
