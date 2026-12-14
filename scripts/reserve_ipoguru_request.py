import json
from datetime import datetime, timezone
from pathlib import Path

LEDGER = Path("data/ipoguru-usage.json")
DAILY_LIMIT = 10


def main():
    today = datetime.now(timezone.utc).date().isoformat()
    if LEDGER.exists():
        try:
            ledger = json.loads(LEDGER.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as error:
            raise SystemExit(f"Cannot read IPO Guru quota ledger safely: {error}")
    else:
        ledger = {"date_utc": today, "requests": 0}

    if not isinstance(ledger, dict):
        raise SystemExit("IPO Guru quota ledger is invalid; refusing to make an API request.")

    stored_date = ledger.get("date_utc")
    count = ledger.get("requests", 0)
    if not isinstance(count, int) or isinstance(count, bool) or count < 0:
        raise SystemExit("IPO Guru quota count is invalid; refusing to make an API request.")

    if stored_date != today:
        count = 0

    if count >= DAILY_LIMIT:
        raise SystemExit(
            f"Daily IPO Guru request limit reached ({count}/{DAILY_LIMIT} UTC requests). "
            "No API request was made."
        )

    count += 1
    LEDGER.parent.mkdir(parents=True, exist_ok=True)
    LEDGER.write_text(
        json.dumps({"date_utc": today, "requests": count, "daily_limit": DAILY_LIMIT}, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Reserved IPO Guru API request {count}/{DAILY_LIMIT} for {today} UTC.")


if __name__ == "__main__":
    main()
