"""Property tests for the canonical payload hash (protocol §1) and cross-service parity."""
import importlib.util
import os
import unicodedata
import uuid

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.core.auth import CanonicalizationError, compute_payload_hash

_spec = importlib.util.spec_from_file_location(
    "primary_canonical",
    os.path.join(os.path.dirname(__file__), "..", "..", "services", "primary-demo", "app", "canonical.py"))
primary_canonical = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(primary_canonical)

keys = st.text(st.characters(blacklist_categories=("Cs",)), min_size=1, max_size=12)
scalars = st.one_of(st.none(), st.booleans(), st.integers(-10**9, 10**9),
                    st.text(st.characters(blacklist_categories=("Cs",)), max_size=30))
json_values = st.recursive(scalars, lambda c: st.one_of(st.lists(c, max_size=4), st.dictionaries(keys, c, max_size=4)),
                           max_leaves=12)
payloads = st.dictionaries(keys, json_values, max_size=6)


@settings(max_examples=300)
@given(payloads, st.uuids())
def test_continuity_and_primary_hash_agree(payload, integration_id):
    """The primary recomputes the hash independently; both implementations must agree on every input."""
    try:
        ours = compute_payload_hash(payload, integration_id)
    except CanonicalizationError:
        with pytest.raises(ValueError):
            primary_canonical.payload_hash(payload, str(integration_id))
        return
    assert ours == primary_canonical.payload_hash(payload, str(integration_id))
    assert len(ours) == 64


@settings(max_examples=200)
@given(payloads, st.uuids())
def test_hash_ignores_key_order(payload, integration_id):
    reordered = dict(reversed(list(payload.items())))
    assert compute_payload_hash(payload, integration_id) == compute_payload_hash(reordered, integration_id)


@settings(max_examples=200)
@given(st.text(st.characters(blacklist_categories=("Cs",)), max_size=40), st.uuids())
def test_hash_normalizes_nfc_and_whitespace(s, integration_id):
    a = compute_payload_hash({"name": s}, integration_id)
    b = compute_payload_hash({"name": "  " + unicodedata.normalize("NFD", s) + "\t"}, integration_id)
    assert a == b


@given(payloads, st.uuids(), st.uuids())
def test_hash_binds_integration(payload, a, b):
    if a != b:
        assert compute_payload_hash(payload, a) != compute_payload_hash(payload, b)


def test_floats_rejected():
    with pytest.raises(CanonicalizationError):
        compute_payload_hash({"quantity": 1.5}, uuid.uuid4())


def test_different_values_differ():
    i = uuid.uuid4()
    assert compute_payload_hash({"name": "a"}, i) != compute_payload_hash({"name": "b"}, i)
