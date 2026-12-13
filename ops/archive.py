"""Keep a private, append-only archive of verified daily market packets."""
import base64
import datetime as dt
import gzip
import io
import json
import os
import sqlite3
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

SOURCE = "https://xinyuxia.cn/api/market-snapshot"


def archive(raw, path):
    packed = base64.b64decode(json.loads(raw)["body"], validate=True)
    with gzip.GzipFile(fileobj=io.BytesIO(packed)) as stream:
        data = json.loads(stream.read(32 * 1024**2 + 1))
    day = data["asOf"]
    today = dt.datetime.now(ZoneInfo("Asia/Shanghai")).date()
    size = len(data["market"])
    indices = data["indices"]
    signals = data["scan"]
    if not (
        data["schema"] == 2
        and dt.date.fromisoformat(day) <= today
        and 4500 <= size <= 10000
        and len({row["stock"]["code"] for row in data["market"]}) == size
        and len(indices) == 4
        and all(i["points"][-1][0] == day for i in indices)
        and data["limit"]["filterDate"] == day == signals["scanDate"]
        and data["limit"]["items"]
        and signals["universeSize"] == size
        and size * 0.8 <= signals["processedHistoryCount"] <= size
        and all(row["signalDate"] == day for row in signals["items"])
    ):
        raise ValueError("Invalid market packet")
    db = sqlite3.connect(path)
    try:
        with db:
            db.execute("""CREATE TABLE IF NOT EXISTS editions(
                day TEXT PRIMARY KEY, universe INTEGER, processed INTEGER,
                signals INTEGER, limit_stocks INTEGER, packet BLOB NOT NULL)""")
            db.execute("""CREATE TABLE IF NOT EXISTS index_close(
                day TEXT, code TEXT, price REAL NOT NULL, PRIMARY KEY(day, code))""")
            latest = db.execute("SELECT max(day) FROM editions").fetchone()[0]
            if latest and day < latest:
                raise ValueError("Date regression")
            if day != latest:
                db.execute("INSERT INTO editions VALUES(?,?,?,?,?,?)", (
                    day, size, signals["processedHistoryCount"], len(signals["items"]),
                    len(data["limit"]["items"]), packed))
                db.executemany("INSERT INTO index_close VALUES(?,?,?)",
                               [(day, i["code"], i["points"][-1][1]) for i in indices])
            print(day, "stocks", size, "signals", len(signals["items"]),
                  "archive days", db.execute("SELECT count(*) FROM editions").fetchone()[0])
    finally:
        db.close()


if __name__ == "__main__":
    with urllib.request.urlopen(SOURCE, timeout=30) as response:
        archive(response.read(6_000_100), Path(os.environ["STATE_DIRECTORY"]) / "market.sqlite")
