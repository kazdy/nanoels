#!/usr/bin/env python3
"""python3 kw/pi/test/tools_test.py : tools.json migration and saving programs without overwriting."""
import json
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import server  # noqa: E402

OLD = {"tools": [
    {"id": "T1", "name": "My roughing tool", "kind": "turn", "holder": "SCLCR", "insert": "CCMT 09T304", "material": "carbide", "noseR": 0.4, "offX": -1.25, "offZ": 0.5, "notes": "keep"},
    {"id": "T4", "name": "Threading", "kind": "thread", "insert": "16ER AG60", "material": "carbide"},
    {"id": "T5", "name": "Threading full form", "kind": "thread", "insert": "16ER 1.5 ISO", "material": "carbide"},
    {"id": "T7", "name": "5 mm drill (live tool)", "kind": "drill", "dia": 5, "material": "hss", "offX": ""},
    {"id": "T20", "name": "Mine", "kind": "groove", "width": 3},
]}
with tempfile.TemporaryDirectory() as d:
    s = server.Store(d, None)
    assert s.tools()["version"] == 2 and any(t["slot"] == "tail" for t in s.tools()["tools"]), "defaults have a tailstock magazine"
    server.write_json(os.path.join(d, "tools.json"), OLD)
    new = {t["id"]: t for t in s.tools()["tools"]}
    assert new["T1"]["offX"] == -1.25 and new["T1"]["notes"] == "keep" and new["T1"]["slot"] == "post"
    assert new["T4"]["sharp"] is True and new["T5"]["sharp"] is False
    assert new["T7"]["slot"] == "post" and "offX" not in new["T7"], "an old drill is a live tool"
    assert new["T20"]["name"] == "Mine", "an id in use is not taken by the examples"
    tail = [t for t in new.values() if t["slot"] == "tail"]
    assert {"centredrill", "drill", "endmill", "reamer", "tap", "die", "livecentre", "deadcentre"} <= {t["kind"] for t in tail}
    assert os.path.exists(os.path.join(d, "tools.json.v1")) and json.load(open(os.path.join(d, "tools.json.v1"))) == OLD, "the old file is kept"
    again = s.tools()
    assert again == s.tools() and len(again["tools"]) == len(new), "migrated once"
    s.save_tools({"tools": [t for t in again["tools"] if t["slot"] == "post"]})
    assert not [t for t in s.tools()["tools"] if t["slot"] == "tail"], "deleted tools do not come back"
    s.save_program("shaft", {"kind": "wizard", "title": "A"}, new=True)
    try:
        s.save_program("shaft", {"title": "B"}, new=True)
        raise SystemExit("overwritten without asking")
    except ValueError as e:
        assert str(e) == "name exists"
    s.save_program("shaft", {"title": "B"})
    assert s.get_program("shaft")["title"] == "B"
print("tools OK: migration, tailstock examples, offsets kept, no silent overwriting")
