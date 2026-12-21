"""Tests for host/node/storage/log resource metrics (dashboard 0.5.0)."""
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

import server  # noqa: E402
from server import (  # noqa: E402
    LogEventScanner,
    ResourceSampler,
    SystemSampler,
    _parse_proc_cgroup,
    parse_cpu_totals,
    parse_diskstats,
    parse_meminfo,
    parse_pressure,
)


class TestParsers(unittest.TestCase):
    def test_cpu_totals(self):
        text = "cpu  10 20 30 40 5 6 7 8 0 0\ncpu0 1 2 3 4 0 0 0 0 0 0\n"
        self.assertEqual(parse_cpu_totals(text), (126, 45))
        self.assertIsNone(parse_cpu_totals("no cpu line"))

    def test_diskstats_keeps_whole_devices_only(self):
        text = (
            " 8 0 sda 1 0 10 0 2 0 20 0 0 0 0\n"
            " 8 1 sda1 1 0 10 0 2 0 20 0 0 0 0\n"
            " 8 2 sda2 1 0 10 0 2 0 20 0 0 0 0\n"
            " 7 0 loop0 9 0 9 0 9 0 9 0 0 0 0\n"
            "259 0 nvme0n1 1 0 8 0 2 0 16 0 0 0 0\n"
            "259 1 nvme0n1p1 1 0 8 0 2 0 16 0 0 0 0\n"
        )
        disks = parse_diskstats(text)
        self.assertEqual(set(disks), {"sda", "nvme0n1"})
        self.assertEqual(disks["sda"]["read_sectors"], 10)
        self.assertEqual(disks["nvme0n1"]["write_sectors"], 16)

    def test_pressure_and_meminfo(self):
        psi = "some avg10=1.50 avg60=0.50 avg300=0.10 total=123\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n"
        parsed = parse_pressure(psi)
        self.assertEqual(parsed["some"]["avg10"], 1.5)
        self.assertEqual(parsed["full"]["total"], 0.0)
        mem = "MemTotal:       148504836 kB\nMemAvailable:   126494652 kB\n"
        self.assertEqual(parse_meminfo(mem)["MemAvailable"], 126494652)

    def test_proc_cgroup(self):
        text = "0::/system.slice/innova-ibd.service\n"
        self.assertEqual(_parse_proc_cgroup(text), "/system.slice/innova-ibd.service")
        self.assertIsNone(_parse_proc_cgroup("12:memory:/x"))


class TestLogEventScanner(unittest.TestCase):
    def test_incremental_counts_errors_and_reorgs(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "debug.log")
            with open(p, "w") as f:
                f.write("normal line\n")
                f.write("REORGANIZE: disconnect 2 blocks\n")
                f.write("ERROR: Failed to read record\n")
                f.write("no errors detected\n")
            scanner = LogEventScanner()
            scanner.scan(p)
            snap = scanner.snapshot()
            self.assertEqual(snap["log_reorgs"], 1)
            self.assertEqual(snap["log_errors"], 1)
            self.assertIn("reorgan", snap["last_reorg"]["text"].lower())
            # second scan must be incremental, not double-count
            scanner.scan(p)
            self.assertEqual(scanner.snapshot()["log_errors"], 1)
            with open(p, "a") as f:
                f.write("ERROR: another failure\n")
            scanner.scan(p)
            self.assertEqual(scanner.snapshot()["log_errors"], 2)
            # rotation/growth reset must not crash
            os.remove(p)
            with open(p, "w") as f:
                f.write("ERROR: after rotation\n")
            scanner.scan(p)
            # counters are cumulative per dashboard run; rotation only resets the byte offset
            self.assertEqual(scanner.snapshot()["log_errors"], 3)


class TestSystemSampler(unittest.TestCase):
    def test_storage_breakdown_and_cgroup_shape(self):
        with tempfile.TemporaryDirectory() as d:
            Path(d, "blk0001.dat").write_bytes(b"x" * 100)
            Path(d, "wallet.dat").write_bytes(b"w" * 10)
            Path(d, "chainstate").mkdir()
            Path(d, "chainstate", "tree.dat").write_bytes(b"c" * 50)
            Path(d, "blockindex").mkdir()
            Path(d, "blockindex", "records.dat").write_bytes(b"r" * 25)
            Path(d, "debug.log").write_bytes(b"l" * 5)
            cfg = server.Config("127.0.0.1", 8799, 5, 8, 60, 120, 900, 4096,
                                "/bin/true", d, None, None, Path("."))
            s = SystemSampler(cfg)
            out = s.sample(None)
            st = out["storage"]
            self.assertEqual(st["breakdown"]["blocks"], 100)
            self.assertEqual(st["breakdown"]["wallet"], 10)
            self.assertEqual(st["breakdown"]["chainstate"], 50)
            self.assertEqual(st["breakdown"]["blockindex"], 25)
            self.assertEqual(st["breakdown"]["debug_log"], 5)
            self.assertEqual(st["breakdown"]["other"], 0)
            self.assertEqual(st["datadir_total_bytes"], 190)
            self.assertIn("filesystem_free_bytes", st)
            self.assertIn("disk", out)
            self.assertIn("host", out)
            self.assertIsNone(out["cgroup"])

    def test_resource_sampler_history(self):
        rs = ResourceSampler(max_samples=3)
        for i in range(5):
            rs.record({"cgroup": {"memory_current": i, "memory_peak": i},
                       "process": {"rss_bytes": i, "cpu_percent": 1.0},
                       "host": {"cpu_percent": 2.0},
                       "disk": {"read_bytes_per_s": 3.0, "write_bytes_per_s": 4.0}}, 100 + i)
        hist = rs.to_history(10)
        self.assertEqual(len(hist), 3)
        self.assertEqual(hist[-1]["memory_current"], 4)


if __name__ == "__main__":
    unittest.main()
