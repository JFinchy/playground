#!/bin/sh
# Cuts Inter to Latin. The canvas cannot use system fonts, so every glyph is
# downloaded. Run on the full static TTFs from the Inter 4.1 release
# (extras/ttf/): ./subset.sh path/to/extras/ttf
set -e
src=$1
out=$(dirname "$0")
for weight in Light Regular Medium Bold Black; do
  uvx --from 'fonttools==4.*' pyftsubset "$src/Inter-$weight.ttf" \
    --unicodes='U+0020-007E,U+00A0-00FF,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2022,U+2026,U+20AC,U+2122,U+2190-2193,U+2212,U+2713,U+2715' \
    --layout-features='*' --name-IDs='*' \
    --output-file="$out/Inter-$weight.ttf"
done
