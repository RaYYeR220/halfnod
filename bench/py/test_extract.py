import gzip
import json

import pytest

import extract


def cand(bid, tag, bbox, top=None, orig=None, **attrs):
    a = {"backend_node_id": bid, **attrs}
    if bbox is not None:
        a["bounding_box_rect"] = bbox
    c = {"tag": tag, "attributes": json.dumps(a), "backend_node_id": bid}
    if top is not None:
        c["is_top_level_target"] = top
    if orig is not None:
        c["is_original_target"] = orig
    return json.dumps(c)


HTML = """<html backend_node_id="1">
  <body backend_node_id="2">
    <button backend_node_id="3" aria_label="Open menu">
      <text backend_node_id="4">  Menu
      </text>
    </button>
    <div backend_node_id="5" title="Pick a date">
      <span backend_node_id="6">April</span>
      <text backend_node_id="8">12</text>
    </div>
    <a backend_node_id="7"><text backend_node_id="10">Hidden link</text></a>
    <input backend_node_id="9" type="text" name="zip" placeholder="ZIP code"/>
    <span backend_node_id="11">Just a label</span>
    <div backend_node_id="12" role="button"><text backend_node_id="13">Go</text></div>
  </body>
</html>"""


def make_row(pos, neg, step=2, op="CLICK", value=""):
    reprs = ["[a]  Deals -> CLICK", "[input]  -> TYPE: 08817", "[div]  April 12 -> CLICK", "[button]  Go -> CLICK"]
    return {
        "annotation_id": "task-1",
        "action_uid": f"uid-{step}",
        "confirmed_task": "Rent a truck at zip 08817 on April 12",
        "website": "budget",
        "domain": "Travel",
        "operation": json.dumps({"original_op": op, "value": value, "op": op}),
        "pos_candidates": pos,
        "neg_candidates": neg,
        "cleaned_html": HTML,
        "action_reprs": reprs,
        "target_action_index": str(step),
    }


@pytest.fixture
def row():
    # Candidate order is deliberately not DOM order.
    pos = [cand("5", "div", "100,1200.5,80,20", top=True, orig=True)]
    neg = [
        cand("9", "input", "10,50,200,30", type="text", name="zip", placeholder="ZIP code"),
        cand("7", "a", "0,0,0,0"),  # zero-size negative
        cand("3", "button", "10,10,40,20", aria_label="Open menu"),
        cand("11", "span", "300,10,50,20"),  # non-interactive negative
        cand("12", "div", "400,10,50,20", role="button"),
    ]
    return make_row(pos, neg)


def test_positive_div_without_is_clickable_is_kept(row):
    step, _ = extract.row_to_step(row)
    ids = [e["id"] for e in step["els"]]
    assert "5" in ids
    assert step["target"] == ["5"]
    div = next(e for e in step["els"] if e["id"] == "5")
    assert div["tag"] == "div"
    assert div["clickable"] is False
    assert not extract.in_filter(div)


def test_zero_size_and_non_interactive_negatives_dropped(row):
    step, _ = extract.row_to_step(row)
    ids = [e["id"] for e in step["els"]]
    assert "7" not in ids
    assert "11" not in ids
    assert "12" in ids  # role=button keeps a div


def test_dom_order_preserved(row):
    step, _ = extract.row_to_step(row)
    assert [e["id"] for e in step["els"]] == ["3", "5", "9", "12"]


def test_prev_length_equals_step_index(row):
    step, _ = extract.row_to_step(row)
    assert step["step"] == 2
    assert len(step["prev"]) == 2
    assert step["prev"] == row["action_reprs"][:2]
    assert step["nSteps"] == 4


def test_step_fields_and_el_fields(row):
    step, _ = extract.row_to_step(row)
    assert step["taskId"] == "task-1"
    assert step["actionUid"] == "uid-2"
    assert step["website"] == "budget" and step["domain"] == "Travel"
    assert step["task"] == "Rent a truck at zip 08817 on April 12"
    assert step["op"] == "CLICK" and step["value"] == ""
    els = {e["id"]: e for e in step["els"]}
    assert els["3"]["text"] == "Menu"
    assert els["3"]["label"] == "Open menu"
    assert els["5"]["text"] == "April 12"
    assert els["5"]["label"] == "Pick a date"
    assert els["5"]["bbox"] == [100, 1200.5, 80, 20]
    assert els["9"]["inputType"] == "text"
    assert els["9"]["name"] == "zip"
    assert els["9"]["placeholder"] == "ZIP code"
    assert els["9"]["text"] == ""
    assert els["12"]["role"] == "button"
    allowed = {"id", "tag", "text", "role", "label", "placeholder", "inputType", "name", "href", "bbox", "clickable"}
    for e in step["els"]:
        assert set(e) <= allowed
        assert isinstance(e["clickable"], bool)
        assert len(e["bbox"]) == 4


def test_zero_size_positive_kept():
    pos = [cand("7", "a", "0,0,0,0", top=True)]
    step, _ = extract.row_to_step(make_row(pos, [cand("3", "button", "10,10,40,20")]))
    assert [e["id"] for e in step["els"]] == ["3", "7"]
    assert step["target"] == ["7"]


def test_positive_with_missing_bbox_kept():
    pos = [cand("5", "div", None, top=True)]
    step, _ = extract.row_to_step(make_row(pos, []))
    assert step["els"][0]["bbox"] == [0, 0, 0, 0]
    assert step["target"] == ["5"]


def test_empty_positive_list_keeps_step():
    step, stats = extract.row_to_step(make_row([], [cand("3", "button", "10,10,40,20")], step=0))
    assert step["target"] == []
    assert step["prev"] == []
    assert [e["id"] for e in step["els"]] == ["3"]


def test_prefers_top_level_target():
    pos = [
        cand("6", "span", "100,1200,40,20", top=False, orig=True),
        cand("5", "div", "100,1200,80,20", top=True, orig=False),
    ]
    step, _ = extract.row_to_step(make_row(pos, []))
    assert step["target"] == ["5"]
    # every positive stays scannable
    assert [e["id"] for e in step["els"]] == ["5", "6"]


def test_all_positives_are_targets_without_top_level_flag():
    pos = [cand("6", "span", "1,1,4,4"), cand("3", "button", "1,1,4,4")]
    step, _ = extract.row_to_step(make_row(pos, []))
    assert step["target"] == ["3", "6"]


def test_is_clickable_keeps_div_and_sets_flag():
    neg = [cand("11", "span", "1,1,4,4", is_clickable="true")]
    step, _ = extract.row_to_step(make_row([], neg))
    assert step["els"][0]["clickable"] is True


def test_candidate_missing_from_html_goes_last():
    neg = [cand("999", "button", "1,1,4,4"), cand("3", "button", "1,1,4,4")]
    step, stats = extract.row_to_step(make_row([], neg))
    assert [e["id"] for e in step["els"]] == ["3", "999"]
    assert stats["missing_in_html"] == 1


def test_type_operation_and_value():
    pos = [cand("9", "input", "10,50,200,30", top=True)]
    step, _ = extract.row_to_step(make_row(pos, [], step=1, op="TYPE", value="08817"))
    assert step["op"] == "TYPE" and step["value"] == "08817"


def test_text_truncated_to_120_chars():
    html = '<html backend_node_id="1"><a backend_node_id="2">' + ("word " * 100) + "</a></html>"
    r = make_row([], [cand("2", "a", "1,1,4,4")])
    r["cleaned_html"] = html
    step, _ = extract.row_to_step(r)
    assert len(step["els"][0]["text"]) <= 120
    assert step["els"][0]["text"].startswith("word word")


def test_parse_bbox():
    assert extract.parse_bbox("1,2.5,3,4") == [1, 2.5, 3, 4]
    assert extract.parse_bbox("") is None
    assert extract.parse_bbox(None) is None
    assert extract.parse_bbox("a,b,c,d") is None
    assert extract.parse_bbox("1,2,3") is None


def test_build_steps_groups_tasks_and_caps_count():
    rows = []
    for t in ("A", "B", "C"):
        for s in (1, 0):  # out of order within a task
            r = make_row([cand("3", "button", "1,1,4,4", top=True)], [], step=s)
            r["annotation_id"] = t
            r["action_uid"] = f"{t}-{s}"
            rows.append(r)
    steps, stats = extract.build_steps(iter(rows), max_tasks=2)
    assert [(s["taskId"], s["step"]) for s in steps] == [("A", 0), ("A", 1), ("B", 0), ("B", 1)]
    assert stats["tasks"] == 2 and stats["steps"] == 4


def test_write_jsonl_gz_roundtrip(tmp_path, row):
    step, _ = extract.row_to_step(row)
    out = tmp_path / "s.jsonl.gz"
    extract.write_jsonl_gz([step, step], out)
    with gzip.open(out, "rt", encoding="utf-8") as f:
        lines = [json.loads(line) for line in f]
    assert lines == [step, step]
