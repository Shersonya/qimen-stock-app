import base64
import gzip
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from archive import archive


class ArchiveTest(unittest.TestCase):
    def test_repeat_and_reject_corrupt(self):
        raw = (Path(__file__).resolve().parents[1] / "data/market-v2.json").read_bytes()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "test.sqlite"
            archive(raw, path)
            archive(raw, path)
            data = json.loads(gzip.decompress(base64.b64decode(json.loads(raw)["body"])))
            data["scan"]["processedHistoryCount"] = 5
            body = base64.b64encode(gzip.compress(json.dumps(data).encode())).decode()
            with self.assertRaises(ValueError):
                archive(json.dumps({"body": body}), path)
            db = sqlite3.connect(path)
            self.assertEqual(db.execute("select count(*) from editions").fetchone()[0], 1)
            self.assertEqual(db.execute("select count(*) from index_close").fetchone()[0], 4)
            db.close()


if __name__ == "__main__":
    unittest.main()
