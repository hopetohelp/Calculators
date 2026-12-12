#!/usr/bin/env bash
# Prints, as a Markdown table, whether each source answers this machine and whether a web
# page on calc.hopetohelp.net could read it straight from the visitor's browser (that needs
# an Access-Control-Allow-Origin header).
set -u
ORIGIN="https://calc.hopetohelp.net"
UA="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
echo
echo "### Sources: reachable from here, and readable from a browser (CORS)"
echo
echo "| source | HTTP | seconds | Access-Control-Allow-Origin |"
echo "|---|---|---|---|"
while read -r name url; do
  [ -z "$name" ] && continue
  out=$(curl -s -m 40 -o /dev/null -D /tmp/h.txt -w '%{http_code} %{time_total}' -A "$UA" -H "Origin: $ORIGIN" "$url")
  acao=$(tr -d '\r' < /tmp/h.txt | awk -F': ' 'tolower($1)=="access-control-allow-origin" {print $2}' | tail -1)
  echo "| $name | ${out% *} | ${out#* } | ${acao:-none} |"
done <<'LIST'
CBS-API https://api.cbs.gov.il/index/data/price?id=120010&format=json&download=false&last=1
FRED-csv https://fred.stlouisfed.org/graph/fredgraph.csv?id=FEDFUNDS
FRED-api-nokey https://api.stlouisfed.org/fred/series/observations?series_id=FEDFUNDS&file_type=json
BLS-v1 https://api.bls.gov/publicAPI/v1/timeseries/data/CUUR0000SA0
NYFed-EFFR https://markets.newyorkfed.org/api/rates/unsecured/effr/last/1.json
BOI-EXR-USD https://edge.boi.org.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/RER_USD_ILS?startperiod=2026-12-01&format=csv
OECD-SDMX https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_FINMARK,4.0/ISR.M.IR3TIB+CC..?lastNObservations=1&format=csvfilewithlabels
shillerdata https://shillerdata.com/
multpl https://www.multpl.com/s-p-500-pe-ratio/table/by-month
LIST

# Bank of Israel: which content fields (dataflows) exist, to find the policy-rate series.
echo
echo "### Bank of Israel dataflows"
echo
echo '```'
BOI="https://edge.boi.org.il/FusionEdgeServer/sdmx/v2"
curl -s -m 60 -A "$UA" "$BOI/structure/dataflow/BOI.STATISTICS/*/*?format=sdmx-json" \
  | python3 -c '
import json,sys
try:
    d=json.load(sys.stdin)
except Exception as e:
    print("no json:", e); sys.exit()
for f in d.get("data",{}).get("dataflows",[]):
    n=f.get("name") or f.get("names",{})
    if isinstance(n,dict): n=n.get("en") or next(iter(n.values()),"")
    print(f.get("id"), "|", n)
' | head -80
for flow in BR INT IR RIB MNT; do
  echo "--- $flow"
  curl -s -m 60 -A "$UA" "$BOI/data/dataflow/BOI.STATISTICS/$flow/1.0/?lastNObservations=1&format=csv&labels=both" | head -c 1500
  echo
done
echo '```'
