#!/usr/bin/env bash
# Prints, as a Markdown table, whether a web page on calc.hopetohelp.net could read each
# source straight from the visitor's browser (it needs an Access-Control-Allow-Origin header).
set -u
ORIGIN="https://calc.hopetohelp.net"
UA="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
echo
echo "### מה דפדפן יכול לקרוא ישירות (בדיקת CORS)"
echo
echo "| מקור | קוד | Access-Control-Allow-Origin |"
echo "|---|---|---|"
while read -r name url; do
  [ -z "$name" ] && continue
  hdr=$(curl -s -m 30 -o /dev/null -D - -A "$UA" -H "Origin: $ORIGIN" "$url" | tr -d '\r')
  code=$(echo "$hdr" | awk 'toupper($1) ~ /^HTTP/ {c=$2} END {print c}')
  acao=$(echo "$hdr" | awk -F': ' 'tolower($1)=="access-control-allow-origin" {print $2}' | tail -1)
  echo "| $name | ${code:-none} | ${acao:-אין} |"
done <<'EOF'
CBS-API https://api.cbs.gov.il/index/data/price?id=120010&format=json&download=false&last=1
FRED-csv https://fred.stlouisfed.org/graph/fredgraph.csv?id=FEDFUNDS
BOI-SDMX-USD/ILS https://edge.boi.gov.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/RER_USD_ILS?format=csv&lastNObservations=1
BOI-SDMX-rate https://edge.boi.gov.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/BR/1.0/?format=csv&lastNObservations=1
shillerdata https://shillerdata.com/
multpl https://www.multpl.com/s-p-500-pe-ratio/table/by-month
EOF
