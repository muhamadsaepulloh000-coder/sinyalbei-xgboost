"""In-process lightweight observability metrics registry (thread-safe)."""

import threading
from collections import defaultdict, deque
from typing import Deque, Dict


class MetricsRegistry:
    def __init__(self, max_samples: int = 500):
        self._lock = threading.Lock()
        self._max_samples = max_samples
        self._request_counts: Dict[str, int] = defaultdict(int)
        self._error_counts: Dict[str, int] = defaultdict(int)
        self._latencies_ms: Dict[str, Deque[float]] = defaultdict(lambda: deque(maxlen=max_samples))
        self._job_durations_s: Dict[str, Deque[float]] = defaultdict(lambda: deque(maxlen=100))
        self._gauges: Dict[str, float] = {}

    def record_request(self, method: str, path: str, status_code: int, latency_ms: float) -> None:
        key = f"{method} {path}"
        with self._lock:
            self._request_counts[key] += 1
            if status_code >= 400:
                self._error_counts[f"{key}:{status_code}"] += 1
            self._latencies_ms[key].append(float(latency_ms))

    def record_job_duration(self, kind: str, duration_s: float) -> None:
        with self._lock:
            self._job_durations_s[kind].append(float(duration_s))

    def set_gauge(self, name: str, value: float) -> None:
        with self._lock:
            self._gauges[name] = float(value)

    def snapshot(self) -> Dict:
        with self._lock:
            latency_summary = {}
            for key, samples in self._latencies_ms.items():
                if not samples:
                    continue
                ordered = sorted(samples)
                p95_idx = min(len(ordered) - 1, int(len(ordered) * 0.95))
                latency_summary[key] = {
                    "count": len(ordered),
                    "avg_ms": round(sum(ordered) / len(ordered), 2),
                    "p95_ms": round(ordered[p95_idx], 2),
                    "max_ms": round(ordered[-1], 2),
                }
            job_summary = {
                kind: {
                    "count": len(vals),
                    "avg_s": round(sum(vals) / len(vals), 2),
                    "last_s": round(vals[-1], 2),
                }
                for kind, vals in self._job_durations_s.items()
                if vals
            }
            return {
                "requests_total": sum(self._request_counts.values()),
                "errors_total": sum(self._error_counts.values()),
                "by_route": latency_summary,
                "errors_by_route": dict(self._error_counts),
                "job_durations": job_summary,
                "gauges": dict(self._gauges),
            }


metrics = MetricsRegistry()
