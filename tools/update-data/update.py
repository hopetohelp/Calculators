#!/usr/bin/env python3
"""Pull fresh numbers for compass/index.html from the official sources.

Runs from .github/workflows/update-data.yml on a schedule. Every source is
fetched, parsed and checked on its own: if one fails, the others still update
and the page keeps the old numbers for the one that failed.

Sources (same ones the page names):
  ilCpi        CBS (Israel) API, index 120010, chained by the monthly % change
  usCpi        FRED CPIAUCNS
  fx           FRED CCUSMA02ILM618N
  ilRate       FRED IRSTCI01ILM156N, else the Bank of Israel's own daily rate
  fedRate      FRED FEDFUNDS
  sp           Robert Shiller's ie_data (shillerdata.com): price, dividend, CPI, real total return
  multiples    P/E, earnings yield, dividend yield and CAPE from the same Shiller file;
               price/book and price/sales have no reachable source and stay as they are
  growth (D)   annual rows for the growth-multiple calculator, from the same Shiller file

Safety: a new series replaces the old one only if it starts at the same month,
does not end earlier, and matches the old numbers on all history older than the
last two years (sources revise only recent months). Otherwise the old series stays
and the run is reported as failed.

Usage: update.py PAGE.html [--dry-run] [--report report.md]
Needs: Python 3.9+, xlrd (for .xls) or openpyxl (for .xlsx) for the Shiller file.
"""
import argparse
import csv
import datetime as dt
import html as htmlmod
import io
import json
import math
import os
import re
import sys
import time
import urllib.request

UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
      "Chrome/124.0 Safari/537.36")
RECENT = 24          # months at the end that a source may revise
HEB_MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי",
              "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"]


# ---------------------------------------------------------------- helpers
def fetch(url, binary=False, tries=2):
    last = None
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=45) as r:
                body = r.read()
            return body if binary else body.decode("utf-8", "replace")
        except Exception as e:  # network hiccup: wait and try again
            last = e
            print(f"  retry {url}: {e}", flush=True)
            time.sleep(5)
    raise RuntimeError(f"fetch failed: {url}: {last}")


def ym_i(s):
    y, m = int(s[:4]), int(s[5:7])
    return y * 12 + m - 1


def i_ym(i):
    return f"{i // 12}-{i % 12 + 1:02d}"


def series_end(s):
    return i_ym(ym_i(s["start"]) + len(s["vals"]) - 1)


def decimals_of(vals):
    """Most decimals used in the last 60 values, so new numbers look like the old ones."""
    best = 0
    for v in vals[-60:]:
        if v is None:
            continue
        t = repr(float(v))
        if "e" in t:
            continue
        best = max(best, len(t.split(".")[1].rstrip("0")) if "." in t else 0)
    return best


def rnd(v, d):
    return None if v is None else round(float(v), d)


def close(a, b, d, rel=1e-6):
    if a is None or b is None:
        return a is None and b is None
    return abs(a - b) <= max(1.5 * 10 ** -d, rel * abs(b))


class Reject(Exception):
    pass


def check_monthly(name, old, new, rel=1e-6, recent=RECENT):
    """New monthly series may replace the old one only if the old history matches."""
    if new["start"] != old["start"]:
        raise Reject(f"{name}: starts {new['start']}, page starts {old['start']}")
    o, n = old["vals"], new["vals"]
    if len(n) < len(o):
        raise Reject(f"{name}: source ends {series_end(new)}, page already has {series_end(old)}")
    d = decimals_of(o)
    bad = [i for i in range(max(0, len(o) - recent)) if not close(n[i], o[i], d, rel)]
    if bad:
        i = bad[0]
        raise Reject(f"{name}: {len(bad)} old months differ, first {i_ym(ym_i(old['start']) + i)}: "
                     f"page {o[i]} source {n[i]}")
    revised = sum(1 for i in range(max(0, len(o) - recent), len(o)) if not close(n[i], o[i], d, rel))
    return {"added": len(n) - len(o), "revised": revised, "end": series_end(new)}


# ---------------------------------------------------------------- FRED
_FRED_CSV_DOWN = []


def fred(series_id):
    """FRED's API when a FRED_API_KEY is set (free key), else its CSV download.
    The CSV host does not answer GitHub's runners, so without a key this usually fails
    and the callers below fall back to the original publisher where there is one."""
    key = os.environ.get("FRED_API_KEY", "").strip()
    if key:
        data = json.loads(fetch("https://api.stlouisfed.org/fred/series/observations?"
                                f"series_id={series_id}&api_key={key}&file_type=json"))
        return {ym_i(o["date"][:7]): float(o["value"]) for o in data["observations"]
                if o["value"] not in (".", "")}
    if _FRED_CSV_DOWN:
        raise RuntimeError("FRED CSV did not answer earlier in this run; no FRED_API_KEY set")
    try:
        text = fetch(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}", tries=1)
    except Exception:
        _FRED_CSV_DOWN.append(1)
        raise
    rows = list(csv.reader(io.StringIO(text)))
    if len(rows) < 10 or series_id not in rows[0]:
        raise RuntimeError(f"FRED {series_id}: unexpected file: {text[:120]!r}")
    out = {}
    for r in rows[1:]:
        if len(r) < 2 or r[1] in (".", ""):
            continue
        out[ym_i(r[0][:7])] = float(r[1])
    return out


def fred_series(old, series_id):
    pts = fred(series_id)
    start = ym_i(old["start"])
    end = max(pts)
    d = decimals_of(old["vals"])
    vals = []
    for i in range(start, end + 1):
        if i not in pts:
            raise RuntimeError(f"FRED {series_id}: missing month {i_ym(i)}")
        vals.append(rnd(pts[i], d))
    return {"start": old["start"], "vals": vals}


def extend_series(name, old, pts, d=None, tol=None, outliers=0, max_rel=0.0):
    """Add the months after the page's last month from {month_index: value}.
    Where both have a month, they must agree (tol, default: rounding of the page);
    up to `outliers` months may differ, but by no more than max_rel of the value."""
    o = old["vals"]
    start = ym_i(old["start"])
    d = decimals_of(o) if d is None else d
    tol = 1.5 * 10 ** -d if tol is None else tol
    common = [i for i in pts if 0 <= i - start < len(o) and o[i - start] is not None]
    if len(common) < 3:
        raise Reject(f"{name}: fewer than 3 months in common with the page")
    bad = [i for i in common if abs(pts[i] - o[i - start]) > tol]
    if bad and len(bad) <= outliers and all(abs(pts[i] / o[i - start] - 1) <= max_rel for i in bad):
        bad = []
    if bad:
        i = bad[0]
        raise Reject(f"{name}: {len(bad)} of {len(common)} common months differ, first {i_ym(i)}: "
                     f"page {o[i - start]} source {round(pts[i], d + 2)}")
    vals = list(o)
    i = start + len(vals)
    while i in pts:
        vals.append(rnd(pts[i], d))
        i += 1
    return {"start": old["start"], "vals": vals}


def bls_us_cpi(old):
    """CPI-U, not seasonally adjusted (same series as FRED CPIAUCNS), from BLS itself."""
    data = json.loads(fetch("https://api.bls.gov/publicAPI/v1/timeseries/data/CUUR0000SA0"))
    if data.get("status") != "REQUEST_SUCCEEDED":
        raise RuntimeError(f"BLS: {data.get('status')} {data.get('message')}")
    pts = {}
    for o in data["Results"]["series"][0]["data"]:
        if o["period"].startswith("M") and o["period"] != "M13":
            try:
                pts[int(o["year"]) * 12 + int(o["period"][1:]) - 1] = float(o["value"])
            except ValueError:
                pass
    return extend_series("usCpi (BLS)", old, pts)


def nyfed_fed_funds(old):
    """Monthly average of the daily effective fed funds rate (what FEDFUNDS is), from the NY Fed.
    FEDFUNDS averages every calendar day, a weekend or holiday carrying the last rate."""
    begin = i_ym(ym_i(series_end(old)) - 12) + "-01"
    data = json.loads(fetch("https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?"
                            f"startDate={begin}&endDate={dt.date.today().isoformat()}"))
    daily = {dt.date.fromisoformat(r["effectiveDate"]): float(r["percentRate"])
             for r in data.get("refRates", []) if r.get("percentRate") is not None}
    if len(daily) < 100:
        raise RuntimeError(f"NY Fed: only {len(daily)} days")
    first, last = min(daily), max(daily)
    sums, rate, day = {}, None, first
    while day <= last:
        rate = daily.get(day, rate)
        k = day.year * 12 + day.month - 1
        sums.setdefault(k, []).append(rate)
        day += dt.timedelta(days=1)
    this_month = dt.date.today().year * 12 + dt.date.today().month - 1
    first_k = first.year * 12 + first.month - 1
    pts = {k: sum(v) / len(v) for k, v in sums.items() if first_k < k < this_month}
    # the last month counts only once its last day has a rate
    last_k = last.year * 12 + last.month - 1
    if (last + dt.timedelta(days=1)).month == last.month:
        pts.pop(last_k, None)
    return extend_series("fedRate (NY Fed)", old, pts, tol=0.0051)


def boi_usd_ils(old):
    """Monthly average of the Bank of Israel's daily representative USD/ILS rate
    (what the OECD series on FRED averages), for when FRED doesn't answer."""
    begin = i_ym(ym_i(series_end(old)) - 12) + "-01"
    text = fetch("https://edge.boi.org.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/"
                 f"RER_USD_ILS?c%5BDATA_TYPE%5D=OF00&startperiod={begin}&format=csv")
    rows = list(csv.DictReader(io.StringIO(text)))
    if not rows or "TIME_PERIOD" not in rows[0] or "OBS_VALUE" not in rows[0]:
        raise RuntimeError(f"BOI: unexpected answer: {text[:160]!r}")
    days = {}
    for r in rows:
        try:
            d, v = dt.date.fromisoformat(r["TIME_PERIOD"][:10]), float(r["OBS_VALUE"])
        except ValueError:
            continue
        days[d] = v
    if len(days) < 100:
        raise RuntimeError(f"BOI: only {len(days)} days")
    sums = {}
    for d, v in days.items():
        sums.setdefault(d.year * 12 + d.month - 1, []).append(v)
    today = dt.date.today()
    this_month = today.year * 12 + today.month - 1
    first = min(days)
    first_k = first.year * 12 + first.month - 1
    pts = {k: sum(v) / len(v) for k, v in sums.items() if first_k < k < this_month}
    # the OECD average sometimes differs from the Bank of Israel's own by up to ~1% in a month
    return extend_series("fx (BOI)", old, pts, tol=0.004, outliers=2, max_rel=0.02)


def boi_policy_rate(old):
    """Monthly average of the Bank of Israel's own interest rate (BR / MNT_RIB_BOI_D), every
    calendar day counted and a day with no row carrying the last rate, for when FRED
    (OECD IRSTCI01ILM156N, the same rate averaged) doesn't answer."""
    begin = i_ym(ym_i(series_end(old)) - 12) + "-01"
    text = fetch("https://edge.boi.org.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/BR/1.0/"
                 f"MNT_RIB_BOI_D?startperiod={begin}&format=csv")
    rows = list(csv.DictReader(io.StringIO(text)))
    if not rows or "TIME_PERIOD" not in rows[0] or "OBS_VALUE" not in rows[0]:
        raise RuntimeError(f"BOI rate: unexpected answer: {text[:160]!r}")
    daily = {}
    for r in rows:
        try:
            daily[dt.date.fromisoformat(r["TIME_PERIOD"][:10])] = float(r["OBS_VALUE"])
        except ValueError:
            continue
    if len(daily) < 100:
        raise RuntimeError(f"BOI rate: only {len(daily)} days")
    first, last = min(daily), max(daily)
    sums, rate, day = {}, None, first
    while day <= last:
        rate = daily.get(day, rate)
        sums.setdefault(day.year * 12 + day.month - 1, []).append(rate)
        day += dt.timedelta(days=1)
    today = dt.date.today()
    this_month = today.year * 12 + today.month - 1
    first_k = first.year * 12 + first.month - 1
    pts = {k: sum(v) / len(v) for k, v in sums.items() if first_k < k < this_month}
    last_k = last.year * 12 + last.month - 1
    if (last + dt.timedelta(days=1)).month == last.month:
        pts.pop(last_k, None)
    return extend_series("ilRate (BOI)", old, pts, tol=0.0051)


# ---------------------------------------------------------------- CBS (Israel CPI)
def cbs_months():
    """Monthly % change of index 120010 for the last few years, as {month_index: percent}."""
    today = dt.date.today()
    url = ("https://api.cbs.gov.il/index/data/price?id=120010&format=json&download=false"
           f"&startPeriod=01-{today.year - 3}&endPeriod={today.month:02d}-{today.year}&PageSize=200")
    data = json.loads(fetch(url))
    found = {}

    def walk(x):
        if isinstance(x, dict):
            if "year" in x and "month" in x and "percent" in x:
                if x["percent"] is not None:
                    found[int(x["year"]) * 12 + int(x["month"]) - 1] = float(x["percent"])
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    walk(data)
    if len(found) < 12:
        raise RuntimeError(f"CBS: only {len(found)} months in answer: {json.dumps(data)[:200]}")
    return found


def cbs_series(old):
    pct = cbs_months()
    o = old["vals"]
    start = ym_i(old["start"])
    # the monthly changes CBS gives now must match the page's chain where both exist
    for i, p in pct.items():
        k = i - start
        if 1 <= k < len(o):
            mine = (o[k] / o[k - 1] - 1) * 100
            if abs(mine - p) > 0.051:
                raise Reject(f"ilCpi: CBS gives {p}% for {i_ym(i)}, page chain has {mine:.3f}%")
    vals = list(o)
    i = start + len(vals)
    while i in pct:
        vals.append(round(vals[-1] * (1 + pct[i] / 100), 6))
        i += 1
    return {"start": old["start"], "vals": vals}


# ---------------------------------------------------------------- Shiller
def shiller_rows():
    page = fetch("https://shillerdata.com/")
    links = re.findall(r'href="([^"]*ie_data[^"]*)"', page, re.I)
    if not links:
        raise RuntimeError("shillerdata.com: no ie_data link on the page")
    url = htmlmod.unescape(links[0])
    if url.startswith("//"):
        url = "https:" + url
    blob = fetch(url, binary=True)
    if blob[:2] == b"PK":
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(blob), data_only=True, read_only=True)
        ws = wb["Data"]
        grid = [list(r) for r in ws.iter_rows(values_only=True)]
    else:
        import xlrd
        wb = xlrd.open_workbook(file_contents=blob)
        ws = wb.sheet_by_name("Data")
        grid = [ws.row_values(r) for r in range(ws.nrows)]
    return parse_shiller_grid(grid), url


def parse_shiller_grid(grid):
    head = None
    for r, row in enumerate(grid[:30]):
        cells = [str(c).strip() for c in row]
        if cells[:5] == ["Date", "P", "D", "E", "CPI"]:
            head = r
            break
    if head is None:
        raise RuntimeError("Shiller file: header row Date,P,D,E,CPI not found")
    ncol = max(len(r) for r in grid)
    names = []
    for c in range(ncol):
        parts = []
        for r in range(max(0, head - 2), head + 1):
            v = grid[r][c] if c < len(grid[r]) else ""
            if v not in (None, ""):
                parts.append(str(v).strip())
        names.append(" ".join(parts))

    def col(test, what):
        for c, n in enumerate(names):
            if test(n.lower()):
                return c
        raise RuntimeError(f"Shiller file: column '{what}' not found in {names}")
    c_tr = col(lambda n: "total return" in n and "price" in n and "bond" not in n, "Real Total Return Price")
    c_cape = col(lambda n: ("cape" in n or "p/e10" in n) and "tr" not in n.split() and "excess" not in n, "CAPE")

    def num(v):
        if v in (None, "", "NA", "#N/A"):
            return None
        try:
            x = float(v)
        except (TypeError, ValueError):
            return None
        return None if math.isnan(x) else x
    rows = []
    for row in grid[head + 1:]:
        row = list(row) + [None] * (ncol - len(row))
        dv = num(row[0])
        if dv is None or dv < 1800:
            continue
        y = int(dv)
        m = int(round((dv - y) * 100))
        if not 1 <= m <= 12:
            continue
        p = num(row[1])
        if p is None:
            continue
        rows.append({"ym": f"{y}-{m:02d}", "P": p, "D": num(row[2]), "E": num(row[3]),
                     "CPI": num(row[4]), "TR": num(row[c_tr]), "CAPE": num(row[c_cape])})
    if len(rows) < 1800:
        raise RuntimeError(f"Shiller file: only {len(rows)} monthly rows")
    return {"rows": rows, "columns": {"total_return": names[c_tr], "cape": names[c_cape]}}


def shiller_sp(rows, old):
    if rows[0]["ym"] != old["start"]:
        raise Reject(f"sp: Shiller starts {rows[0]['ym']}, page starts {old['start']}")
    dec = {k: decimals_of(old[k]) for k in ("price", "div", "cpiUs", "realTR")}
    return {"start": rows[0]["ym"],
            "price": [rnd(r["P"], dec["price"]) for r in rows],
            "div": [rnd(r["D"], dec["div"]) for r in rows],
            "cpiUs": [rnd(r["CPI"], dec["cpiUs"]) for r in rows],
            "realTR": [rnd(r["TR"], dec["realTR"]) for r in rows]}


def check_sp(old, new):
    info = None
    for k, rel in (("price", 1e-6), ("div", 1e-6), ("cpiUs", 1e-3)):
        info = check_monthly(f"sp.{k}", {"start": old["start"], "vals": old[k]},
                             {"start": new["start"], "vals": new[k]}, rel=rel)
    # Shiller restates the real total return in dollars of his latest month, so every
    # month moves by the same factor. The page only uses its ratios; compare those.
    o, n = old["realTR"], new["realTR"]
    keep = [i for i in range(max(0, len(o) - RECENT)) if o[i] and n[i]]
    ratios = sorted(n[i] / o[i] for i in keep)
    f = ratios[len(ratios) // 2]
    bad = [i for i in keep if abs(n[i] / o[i] / f - 1) > 2e-3]
    if bad:
        raise Reject(f"sp.realTR: {len(bad)} old months differ beyond the rescale, first "
                     f"{i_ym(ym_i(old['start']) + bad[0])}")
    return info


def shiller_cape(rows, old):
    first = next(i for i, r in enumerate(rows) if r["CAPE"] is not None)
    sub = rows[first:]
    # keep months up to the last one that has a CAPE value
    last = max(i for i, r in enumerate(sub) if r["CAPE"] is not None)
    new = dict(old)
    new["start"] = sub[0]["ym"]
    new["vals"] = [rnd(r["CAPE"], 2) for r in sub[:last + 1]]
    return new


def growth_rows(rows):
    """Annual rows [year, real price, real earnings, CAPE] like the growth calculator needs.

    Real = in dollars of the last month in the file. Each year uses December, or
    its latest month for the current year. Earnings come from the same month, or,
    when that month has none yet, from the latest month of that year that has them.
    A year with no published earnings at all (early in a new year) is left out
    until its first earnings arrive."""
    cpi_last = next(r["CPI"] for r in reversed(rows) if r["CPI"])
    last_row, last_e = {}, {}
    for r in rows:
        y = int(r["ym"][:4])
        last_row[y] = r
        if r["E"] is not None:
            last_e[y] = r
    real = lambda v, r: v * cpi_last / r["CPI"]
    out, through = [], None
    for y in sorted(last_row):
        r = last_row[y]
        er = r if r["E"] is not None else last_e.get(y)
        if er is None:
            if y != max(last_row):
                out.append([y, round(real(r["P"], r), 2), None, None if r["CAPE"] is None else round(r["CAPE"], 2)])
            continue
        out.append([y, round(real(r["P"], r), 2), round(real(er["E"], er), 3),
                    None if r["CAPE"] is None else round(r["CAPE"], 2)])
        through = er["ym"]
    return out, through


def check_growth(old, new):
    """Real values all move by the same factor (new last-month CPI), so compare ratios."""
    o = {r[0]: r for r in old}
    years = [y for y in sorted(o) if y <= max(o) - 2]
    if [r[0] for r in new[:len(years)]] != years:
        raise Reject("growth: years differ from the page")
    nn = {r[0]: r for r in new}
    for col in (1, 2):
        ratios = [nn[y][col] / o[y][col] for y in years if o[y][col] and nn[y][col]]
        ratios.sort()
        f = ratios[len(ratios) // 2]
        off = [y for y in years if o[y][col] and nn[y][col] and abs(nn[y][col] / o[y][col] / f - 1) > 0.003]
        if off:
            raise Reject(f"growth: column {col} differs in {len(off)} years, first {off[0]}")
    off = [y for y in years if (o[y][3] is None) != (nn[y][3] is None) or
           (o[y][3] is not None and abs(o[y][3] - nn[y][3]) > 0.02)]
    if off:
        raise Reject(f"growth: CAPE differs in {len(off)} years, first {off[0]}")
    return {"added": len(new) - len(old), "end": new[-1][0]}


# ---------------------------------------------------------------- ratios from Shiller
# P/E, earnings yield and dividend yield, from the same Shiller file as CAPE: the price
# over trailing 12-month earnings (or dividends). Until December 2026 the page took them
# from multpl.com, whose history is Shiller's but whose latest months use S&P estimates;
# multpl doesn't answer GitHub's runners. Price/book and price/sales have no Shiller
# column, so they stay as the page has them.
SHILLER_RATIOS = {
    "pe": ("E", lambda r: r["P"] / r["E"]),
    "earnings_yield": ("E", lambda r: r["E"] / r["P"] * 100),
    "div_yield": ("D", lambda r: r["D"] / r["P"] * 100),
}
SHILLER_SOURCE = "Robert Shiller (Yale)"
SHILLER_URL = "https://shillerdata.com/"


def shiller_ratio(rows, old, key):
    need, fn = SHILLER_RATIOS[key]
    if rows[0]["ym"] != old["start"]:
        raise Reject(f"{key}: Shiller starts {rows[0]['ym']}, page starts {old['start']}")
    last = max(i for i, r in enumerate(rows) if r[need])
    vals = []
    for r in rows[:last + 1]:
        if not r[need]:
            raise RuntimeError(f"{key}: Shiller has no {need} for {r['ym']}")
        vals.append(rnd(fn(r), 2))
    new = dict(old)
    new["vals"] = vals
    new["source_name"] = SHILLER_SOURCE
    new["source_url"] = SHILLER_URL
    return new


def check_ratio(name, old, new, rel=0.01):
    """Like check_monthly, but history may differ by up to 1%: multpl rounded some months
    differently from Shiller's own numbers (largest gap seen: 0.7%)."""
    if new["start"] != old["start"]:
        raise Reject(f"{name}: starts {new['start']}, page starts {old['start']}")
    o, n = old["vals"], new["vals"]
    if len(n) < len(o) - RECENT:
        raise Reject(f"{name}: source ends {series_end(new)}, much earlier than the page")
    keep = range(max(0, len(o) - RECENT))
    bad = [i for i in keep if i >= len(n) or abs(n[i] / o[i] - 1) > rel]
    if bad:
        i = bad[0]
        raise Reject(f"{name}: {len(bad)} old months differ by more than {rel:.0%}, first "
                     f"{i_ym(ym_i(old['start']) + i)}")
    common = min(len(o), len(n))
    revised = sum(1 for i in range(common) if abs(n[i] - o[i]) > 0.005)
    return {"added": len(n) - len(o), "revised": revised, "end": series_end(new)}


# ---------------------------------------------------------------- page I/O
RAW_OPEN = '<script id="raw-data" type="application/json">'


def read_page(path):
    s = open(path, encoding="utf-8").read()
    a = s.index(RAW_OPEN) + len(RAW_OPEN)
    b = s.index("</script>", a)
    i = s.index("const D=[")
    j = s.index("];", i)
    return s, (a, b), json.loads(s[a:b]), (i + 8, j + 1), json.loads(s[i + 8:j + 1])


def write_page(path, s, span_data, data, span_d, growth, earn_through):
    a, b = span_data
    i, j = span_d
    dump = lambda x: json.dumps(x, separators=(",", ":"), ensure_ascii=False)
    parts = [(a, b, dump(data)), (i, j, dump(growth))]
    for a2, b2, text in sorted(parts, reverse=True):
        s = s[:a2] + text + s[b2:]
    if earn_through:
        y, m = int(earn_through[:4]), int(earn_through[5:7])
        s, n = re.subn(r"const EARN_THROUGH=\[\d{4},\d{1,2}\];", f"const EARN_THROUGH=[{y},{m}];", s)
        if n != 1:
            raise RuntimeError("page: const EARN_THROUGH not found")
    open(path, "w", encoding="utf-8").write(s)


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("page")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--report", default="")
    args = ap.parse_args()

    s, span_data, data, span_d, growth = read_page(args.page)
    before = json.dumps([data, growth], sort_keys=True)
    results = []   # (name, status, detail)

    def run(name, fn):
        print(f"- {name} ...", flush=True)
        try:
            info = fn()
            results.append((name, "ok", info))
        except Reject as e:
            results.append((name, "rejected", str(e)))
        except Exception as e:
            results.append((name, "error", f"{type(e).__name__}: {e}"))

    def upd_fred(key, sid):
        new = fred_series(data[key], sid)
        info = check_monthly(key, data[key], new)
        data[key] = new
        return info
    run("ilCpi (CBS 120010)", lambda: (lambda new: (check_monthly("ilCpi", data["ilCpi"], new),
                                                     data.__setitem__("ilCpi", new))[0])(cbs_series(data["ilCpi"])))
    def upd_other(key, fn):
        new = fn(data[key])
        info = check_monthly(key, data[key], new)
        data[key] = new
        return info

    def fred_or(key, sid, fallback):
        try:
            return upd_fred(key, sid)
        except Reject:
            raise
        except Exception as e:
            print(f"  FRED {sid}: {e}; using the original publisher", flush=True)
            info = upd_other(key, fallback)
            info["source"] = "fallback"
            return info
    run("usCpi (FRED CPIAUCNS, else BLS)", lambda: fred_or("usCpi", "CPIAUCNS", bls_us_cpi))
    run("fx (FRED CCUSMA02ILM618N, else BOI)", lambda: fred_or("fx", "CCUSMA02ILM618N", boi_usd_ils))
    run("ilRate (FRED IRSTCI01ILM156N, else BOI)", lambda: fred_or("ilRate", "IRSTCI01ILM156N", boi_policy_rate))
    run("fedRate (FRED FEDFUNDS, else NY Fed)", lambda: fred_or("fedRate", "FEDFUNDS", nyfed_fed_funds))

    earn_through = None
    shiller = {}
    print("- Shiller file ...", flush=True)
    try:
        parsed, url = shiller_rows()
        shiller = parsed
        results.append(("Shiller file", "ok", {"url": url, "rows": len(parsed["rows"]),
                                               "last": parsed["rows"][-1]["ym"], **parsed["columns"]}))
    except Exception as e:
        results.append(("Shiller file", "error", f"{type(e).__name__}: {e}"))
    if shiller:
        rows = shiller["rows"]

        def upd_sp():
            new = shiller_sp(rows, data["sp"])
            info = check_sp(data["sp"], new)
            data["sp"] = new
            return info

        def upd_cape():
            old = data["multiples"]["shiller_pe"]
            new = shiller_cape(rows, old)
            info = check_monthly("shiller_pe", old, new, rel=1e-3)
            data["multiples"]["shiller_pe"] = new
            return info

        def upd_growth():
            nonlocal growth, earn_through
            new, et = growth_rows(rows)
            info = check_growth(growth, new)
            growth = new
            earn_through = et
            info["earnings_through"] = et
            return info
        run("sp (Shiller)", upd_sp)
        run("shiller_pe (Shiller)", upd_cape)
        run("growth multiple (Shiller)", upd_growth)

        for key in SHILLER_RATIOS:
            def upd_ratio(key=key):
                old = data["multiples"][key]
                new = shiller_ratio(rows, old, key)
                info = check_ratio(key, old, new)
                data["multiples"][key] = new
                return info
            run(f"{key} (Shiller)", upd_ratio)

    for key in ("pb", "ps"):
        p = data["multiples"][key]["points"][-1]
        results.append((f"{key} (unchanged)", "ok",
                        {"kept_at": f"{p[0]}-{p[1]:02d}", "why": "no source reachable from GitHub"}))

    changed = json.dumps([data, growth], sort_keys=True) != before
    if changed and not args.dry_run:
        write_page(args.page, s, span_data, data, span_d, growth, earn_through)

    failed = [r for r in results if r[1] != "ok"]
    lines = ["| מקור | מצב | פרטים |", "|---|---|---|"]
    for name, st, info in results:
        mark = {"ok": "✅", "rejected": "⚠️ נדחה", "error": "❌ שגיאה"}[st]
        det = info if isinstance(info, str) else ", ".join(f"{k}={v}" for k, v in info.items())
        lines.append(f"| {name} | {mark} | {det.replace('|', '/')} |")
    summary = ("השתנו נתונים" if changed else "אין נתונים חדשים") + (" (ניסיון בלבד, לא נשמר)" if args.dry_run else "")
    report = f"### עדכון נתוני המחשבונים: {summary}\n\n" + "\n".join(lines) + "\n"
    print(report)
    if args.report:
        open(args.report, "w", encoding="utf-8").write(report)
    gh_out = os.environ.get("GITHUB_OUTPUT")
    if gh_out:
        with open(gh_out, "a") as f:
            f.write(f"changed={'true' if changed else 'false'}\nfailed={len(failed)}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
