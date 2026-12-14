import json
import re
import subprocess
import sys
import tempfile
from datetime import date, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "ipos.json"
HTML = ROOT / "index.html"
ACCOUNT = ROOT / "assets" / "account.js"


def fail(message):
    raise SystemExit("VALIDATION FAILED: " + message)


def numeric(value, label, allow_negative=False):
    if value is None or value == "":
        return
    if isinstance(value, bool):
        fail(f"{label} must not be boolean")
    try:
        number = float(str(value).replace(",", "").strip())
    except (TypeError, ValueError):
        fail(f"{label} is not numeric: {value!r}")
    if number != number or number in (float("inf"), float("-inf")):
        fail(f"{label} must be finite")
    if not allow_negative and number < 0:
        fail(f"{label} cannot be negative")


def main():
    for path in (DATA, HTML, ACCOUNT):
        if not path.is_file():
            fail(f"required file is missing: {path.relative_to(ROOT)}")

    try:
        payload = json.loads(DATA.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        fail(f"IPO feed is not valid JSON: {error}")

    if not isinstance(payload, dict) or not isinstance(payload.get("data"), list):
        fail("IPO feed must be an object with a data array")
    records = payload["data"]
    if not records:
        fail("IPO feed is empty")
    if payload.get("count") != len(records):
        fail("IPO feed count does not match its data array")
    if not isinstance(payload.get("updated_at"), str):
        fail("IPO feed has no updated_at timestamp")
    try:
        datetime.fromisoformat(payload["updated_at"].replace("Z", "+00:00"))
    except ValueError:
        fail("IPO feed updated_at is not a valid ISO timestamp")

    seen = set()
    for i, item in enumerate(records):
        if not isinstance(item, dict):
            fail(f"record {i} is not an object")
        name = item.get("name") or item.get("display_name")
        identity = str(item.get("slug") or item.get("id") or name or "").strip().casefold()
        if not name or not identity:
            fail(f"record {i} has no usable name or identity")
        if identity in seen:
            fail(f"duplicate IPO identity: {identity}")
        seen.add(identity)
        for field in ("open_date", "close_date", "allotment_date", "listing_date"):
            value = item.get(field)
            if value not in (None, ""):
                if not isinstance(value, str):
                    fail(f"record {i} {field} must be a string")
                try:
                    date.fromisoformat(value)
                except ValueError:
                    fail(f"record {i} {field} is not YYYY-MM-DD")
        for field in ("issue_price", "issue_size", "lot_size", "min_investment",
                      "price_min", "price_max", "subscription_total", "listing_price", "cmp"):
            numeric(item.get(field), f"record {i} {field}")
        for field in ("listing_gain_percent", "current_gain_percent"):
            numeric(item.get(field), f"record {i} {field}", allow_negative=True)
        low, high = item.get("price_min"), item.get("price_max")
        if low not in (None, "") and high not in (None, "") and float(low) > float(high):
            fail(f"record {i} price_min exceeds price_max")
        if item.get("lot_size") not in (None, "") and float(item["lot_size"]) <= 0:
            fail(f"record {i} lot_size must be positive")
        gmp = item.get("gmp")
        if gmp is not None:
            if not isinstance(gmp, dict):
                fail(f"record {i} gmp must be an object or null")
            numeric(gmp.get("price"), f"record {i} gmp.price", allow_negative=True)
            numeric(gmp.get("percentage"), f"record {i} gmp.percentage", allow_negative=True)

    html = HTML.read_text(encoding="utf-8")
    for required in ('id="ipo-list"', 'id="data-warning"', 'id="account-modal"',
                     'assets/account.js', 'data/ipos.json'):
        if required not in html:
            fail(f"index.html is missing required integration: {required}")

    if 'let rows=[],filter="open"' not in html:
        fail("IPO dashboard must show Open IPOs by default")
    if 'data-filter="open" aria-pressed="true"' not in html:
        fail("Open IPOs must be the initially active status filter")
    if 'class="board-tab active" data-board="all" aria-pressed="true"' not in html:
        fail("All IPO categories must remain enabled so Mainboard and SME IPOs are included")
    if 'class="ipo-allotment-check"' not in html:
        fail("IPO cards are missing the allotment-check action")
    if r"\n" in html:
        fail("index.html contains literal escaped newline sequences; use actual line breaks in markup")

    # Parse every inline script and the account module with Node, without executing them.
    scripts = re.findall(r"<script(?:\s[^>]*)?>([\s\S]*?)</script>", html, flags=re.I)
    for i, script in enumerate(scripts):
        if not script.strip():
            continue
        result = subprocess.run(["node", "--check", "--input-type=commonjs"],
                                input=script, text=True, capture_output=True)
        if result.returncode:
            fail(f"inline JavaScript block {i + 1} has a syntax error: {result.stderr.strip()}")
    result = subprocess.run(["node", "--check", "--input-type=module"],
                            input=ACCOUNT.read_text(encoding="utf-8"),
                            text=True, capture_output=True)
    if result.returncode:
        fail("assets/account.js has a syntax error: " + result.stderr.strip())

    print(f"Release validation passed: {len(records)} IPO records; frontend assets and JavaScript syntax are valid.")


if __name__ == "__main__":
    try:
        main()
    except FileNotFoundError as error:
        fail(f"required runtime tool is unavailable: {error}")
