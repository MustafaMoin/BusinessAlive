"""Property tests for signed proof reports (ADR-0003): a report keeps a valid signature after a browser
round trip (JavaScript writes 30.0 as 30), and any changed value breaks it."""
import json

from hypothesis import given, settings
from hypothesis import strategies as st

from app import proof

keys = st.text(st.characters(min_codepoint=97, max_codepoint=122), min_size=1, max_size=8)
scalars = st.one_of(st.none(), st.booleans(), st.integers(-10**6, 10**6),
                    st.floats(-1e6, 1e6, allow_nan=False, allow_infinity=False).map(lambda f: round(f, 1)),
                    st.text(max_size=20))
reports = st.recursive(scalars, lambda c: st.one_of(st.lists(c, max_size=4), st.dictionaries(keys, c, max_size=4)),
                       max_leaves=20).map(lambda v: {"report_id": "r", "body": v})


def js_round_trip(value):
    """What JSON.parse(JSON.stringify(x)) gives back: integral floats lose their fraction."""
    def conv(v):
        if isinstance(v, float) and v.is_integer():
            return int(v)
        if isinstance(v, dict):
            return {k: conv(x) for k, x in v.items()}
        if isinstance(v, list):
            return [conv(x) for x in v]
        return v
    return conv(json.loads(json.dumps(value)))


@settings(max_examples=200, deadline=None)
@given(reports)
def test_signature_survives_browser_round_trip(report):
    sig = proof.sign(report)
    assert proof.verify_signature(report, sig)
    assert proof.verify_signature(js_round_trip(report), sig)


@settings(max_examples=200, deadline=None)
@given(reports, scalars)
def test_any_changed_value_breaks_the_signature(report, new):
    sig = proof.sign(report)
    tampered = dict(report, body={"x": new}) if report["body"] != {"x": new} else dict(report, report_id="other")
    assert not proof.verify_signature(tampered, sig)


def test_integral_float_example():
    report = {"report_id": "r", "recovery": {"drain_seconds": 30.0, "p50": 2.5}}
    sig = proof.sign(report)
    assert proof.verify_signature({"report_id": "r", "recovery": {"drain_seconds": 30, "p50": 2.5}}, sig)
