"""Property tests for the health state machine and retry backoff (protocol: health + relay)."""
import random

from hypothesis import given, settings
from hypothesis import strategies as st

from app.core.auth import backoff_seconds
from worker import THRESHOLD, next_health

STATES = ["UNKNOWN", "ONLINE", "DEGRADED", "OFFLINE", "RECOVERING"]


def run(start: str, seq: list[bool]):
    h, f, s = start, 0, 0
    trace = [h]
    for ok in seq:
        h, f, s = next_health(h, f, s, ok)
        trace.append(h)
    return trace


@settings(max_examples=500)
@given(st.sampled_from(STATES), st.lists(st.booleans(), max_size=40))
def test_never_jumps_offline_to_online(start, seq):
    trace = run(start, seq)
    for a, b in zip(trace, trace[1:]):
        assert not (a == "OFFLINE" and b == "ONLINE")
        assert not (a == "RECOVERING" and b == "ONLINE")  # only reconciliation may finish recovery


@settings(max_examples=500)
@given(st.sampled_from(STATES), st.lists(st.booleans(), max_size=30))
def test_three_consecutive_failures_mean_offline(start, seq):
    trace = run(start, seq + [False] * THRESHOLD)
    assert trace[-1] == "OFFLINE"


@settings(max_examples=300)
@given(st.lists(st.booleans(), max_size=30))
def test_offline_needs_three_consecutive_successes(seq):
    trace = run("OFFLINE", seq)
    for i in range(1, len(trace)):
        if trace[i - 1] == "OFFLINE" and trace[i] == "RECOVERING":
            assert i >= THRESHOLD and all(seq[i - THRESHOLD:i])


def test_unknown_requires_three_successes():
    assert run("UNKNOWN", [True, True]) == ["UNKNOWN", "UNKNOWN", "UNKNOWN"]
    assert run("UNKNOWN", [True, True, True])[-1] == "ONLINE"


def test_online_first_failure_degrades_and_success_restores():
    assert run("ONLINE", [False]) == ["ONLINE", "DEGRADED"]
    assert run("ONLINE", [False, True])[-1] == "ONLINE"


def test_recovering_failure_returns_offline():
    assert run("RECOVERING", [False])[-1] == "OFFLINE"


@given(st.integers(1, 50), st.integers(0, 2**32))
def test_backoff_schedule_bounded(n, seed):
    d = backoff_seconds(n, 2.0, rng=random.Random(seed))
    base = min(2.0 * 2 ** (n - 1), 60.0)
    assert base <= d <= base * 1.2


def test_backoff_sequence():
    r = random.Random(0)
    mins = [min(2 * 2 ** (n - 1), 60) for n in range(1, 8)]
    assert mins == [2, 4, 8, 16, 32, 60, 60]
    assert all(backoff_seconds(n, rng=r) >= m for n, m in zip(range(1, 8), mins))
