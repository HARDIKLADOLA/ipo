import json
import os
import re
import sys
import tempfile
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

API_URL = "https://www.ipoguru.in/api/v2/ipos"
OUTPUT = Path("data/ipos.json")

DATE_FIELDS = ("open_date", "close_date", "allotment_date", "listing_date")
NON_NEGATIVE_FIELDS = (
    "issue_price", "issue_size", "lot_size", "min_investment",
    "price_min", "price_max", "subscription_total", "listing_price", "cmp",
)
SIGNED_FIELDS = ("listing_gain_percent", "current_gain_percent")
GMP_SIGNED_FIELDS = ("price", "percentage")
IDENTITY_FIELDS = ("slug", "id", "name", "display_name")


def fail(message):
    raise SystemExit(message)


def numeric_value(value, field, index, allow_negative=False):
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        fail(f"IPO record {index}: {field} must be numeric, not boolean.")
    try:
        number = Decimal(str(value).replace(",", "").strip())
    except (InvalidOperation, ValueError):
        fail(f"IPO record {index}: {field} has invalid numeric value {value!r}.")
    if not number.is_finite():
        fail(f"IPO record {index}: {field} must be a finite number.")
    if not allow_negative and number < 0:
        fail(f"IPO record {index}: {field} cannot be negative.")
    return number


def validate_records(records):
    if not isinstance(records, list) or not records:
        fail("API response contained an empty or missing data array; existing data was preserved.")

    seen = set()
    for index, record in enumerate(records):
        if not isinstance(record, dict):
            fail(f"IPO record {index} is not an object; existing data was preserved.")

        identity = next((record.get(k) for k in IDENTITY_FIELDS if record.get(k) not in (None, "")), None)
        if identity is None:
            fail(f"IPO record {index} has no name, display name, slug or ID.")
        identity_key = str(record.get("slug") or record.get("id") or identity).strip().casefold()
        if identity_key in seen:
            fail(f"Duplicate IPO identifier detected at record {index}: {identity_key!r}.")
        seen.add(identity_key)

        for field in DATE_FIELDS:
            value = record.get(field)
            if value in (None, ""):
                continue
            if not isinstance(value, str):
                fail(f"IPO record {index}: {field} must be an ISO date string.")
            try:
                date.fromisoformat(value)
            except ValueError:
                fail(f"IPO record {index}: invalid {field} date {value!r}.")

        for field in NON_NEGATIVE_FIELDS:
            numeric_value(record.get(field), field, index)
        for field in SIGNED_FIELDS:
            numeric_value(record.get(field), field, index, allow_negative=True)

        low = numeric_value(record.get("price_min"), "price_min", index)
        high = numeric_value(record.get("price_max"), "price_max", index)
        if low is not None and high is not None and low > high:
            fail(f"IPO record {index}: price_min is greater than price_max.")

        lot_size = numeric_value(record.get("lot_size"), "lot_size", index)
        if lot_size is not None and lot_size <= 0:
            fail(f"IPO record {index}: lot_size must be greater than zero.")

        gmp = record.get("gmp")
        if gmp is not None:
            if not isinstance(gmp, dict):
                fail(f"IPO record {index}: gmp must be an object or null.")
            for field in GMP_SIGNED_FIELDS:
                numeric_value(gmp.get(field), f"gmp.{field}", index, allow_negative=True)
            numeric_value(gmp.get("estimated_listing_price"), "gmp.estimated_listing_price", index)

    return len(seen)


def main():
    api_key = os.environ.get("IPOGURU_API_KEY", "").strip()
    if not api_key:
        fail("Missing IPOGURU_API_KEY. Add it in GitHub Settings > Secrets and variables > Actions.")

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
        fail(f"IPO Guru API returned HTTP {error.code}. Existing data was preserved.")
    except (URLError, TimeoutError) as error:
        fail(f"Could not reach IPO Guru API: {error}")
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        fail(f"IPO Guru returned invalid JSON: {error}. Existing data was preserved.")

    if not isinstance(payload, dict) or payload.get("success") is not True:
        fail("Unexpected IPO Guru API response. Existing data was preserved.")

    records = payload.get("data")
    record_count = validate_records(records)

    if payload.get("count") is not None:
        try:
            declared_count = int(payload["count"])
        except (TypeError, ValueError):
            fail("API record count is invalid. Existing data was preserved.")
        if declared_count != record_count:
            fail(
                f"API count mismatch: declared {declared_count}, received {record_count}. "
                "Existing data was preserved."
            )

    # Protect the last good snapshot from an accidentally truncated API response.
    if OUTPUT.exists():
        try:
            previous = json.loads(OUTPUT.read_text(encoding="utf-8"))
            previous_records = previous.get("data") if isinstance(previous, dict) else previous
            if isinstance(previous_records, list) and len(previous_records) >= 20:
                minimum_allowed = max(20, int(len(previous_records) * 0.60))
                if record_count < minimum_allowed:
                    fail(
                        f"API returned only {record_count} IPOs; expected at least "
                        f"{minimum_allowed} based on the previous {len(previous_records)}. "
                        "Existing data was preserved."
                    )
        except (OSError, json.JSONDecodeError):
            fail("Could not verify the previous IPO snapshot. Refusing to overwrite it.")

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    document = {
        "source": "IPO Guru",
        "source_url": "https://www.ipoguru.in/",
        "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "count": record_count,
        "data": records,
    }

    # Write beside the destination, then atomically replace the last good snapshot.
    temporary_path = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=OUTPUT.parent,
            prefix=OUTPUT.name + ".",
            suffix=".tmp",
            delete=False,
        ) as temporary:
            temporary_path = Path(temporary.name)
            json.dump(document, temporary, ensure_ascii=False, indent=2)
            temporary.write("\\n")
        temporary_path.replace(OUTPUT)
    finally:
        if temporary_path and temporary_path.exists():
            temporary_path.unlink()

    print(f"Validated and saved {record_count} IPO records to {OUTPUT}.")


if __name__ == "__main__":
    main()
