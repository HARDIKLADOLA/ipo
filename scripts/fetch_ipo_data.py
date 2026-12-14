import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

API_URL = "https://www.ipoguru.in/api/v2/ipos?months=0"
OUTPUT = Path("data/ipos.json")


def main():
    api_key = os.environ.get("IPOGURU_API_KEY", "").strip()
    if not api_key:
        raise SystemExit("Missing IPOGURU_API_KEY. Add it in GitHub Settings > Secrets and variables > Actions.")

    request = Request(
        API_URL,
        headers={
            "X-API-KEY": api_key,
            "Accept": "application/json",
            "User-Agent": "IPORadar/1.0 (GitHub Actions)",
        },
    )

    try:
        with urlopen(request, timeout=30) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        raise SystemExit(f"IPO Guru API returned HTTP {error.code}: {detail[:1000]}")
    except (URLError, TimeoutError) as error:
        raise SystemExit(f"Could not reach IPO Guru API: {error}")

    if not isinstance(payload, dict) or payload.get("success") is not True:
        raise SystemExit(f"Unexpected API response: {json.dumps(payload)[:1000]}")

    records = payload.get("data")
    if not isinstance(records, list):
        raise SystemExit("API response did not contain a data array; refusing to overwrite the existing file.")

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    document = {
        "source": "IPO Guru",
        "source_url": "https://www.ipoguru.in/",
        "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "plan": payload.get("plan"),
        "count": len(records),
        "data": records,
    }
    temporary = OUTPUT.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(OUTPUT)
    print(f"Saved {len(records)} IPO records to {OUTPUT}.")


if __name__ == "__main__":
    main()
