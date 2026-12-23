"""python3 kw/pi/test/agent_test.py : assistant loop with a scripted fake client (no API calls, no SDK needed)."""
import json, os, sys, tempfile, threading, time
from types import SimpleNamespace as NS
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server, agent


def block(**kw):
    return NS(**kw)


class FakeStream:
    def __init__(self, resp, deltas):
        self.resp, self.deltas = resp, deltas
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def __iter__(self):
        for d in self.deltas:
            yield NS(type="content_block_delta", delta=NS(type="text_delta", text=d))
    def get_final_message(self): return self.resp


class FakeClient:
    def __init__(self, script):
        self.script, self.calls = list(script), []
        self.beta = NS(messages=NS(stream=self.stream))
    def stream(self, **kw):
        self.calls.append(kw)
        resp, deltas = self.script.pop(0)
        return FakeStream(resp, deltas)


tmp = tempfile.mkdtemp()
store = server.Store(tmp, os.path.join(tmp, "media"))
script = [
    (NS(stop_reason="tool_use", content=[block(type="text", text="Checking."),
        block(type="tool_use", id="t1", name="get_tool_library", input={}),
        block(type="tool_use", id="t2", name="cutting_data", input={"material": "c45", "kind": "rough", "dia": 125})]), ["Checking."]),
    (NS(stop_reason="tool_use", content=[block(type="tool_use", id="t3", name="save_tool",
        input={"tool": {"id": "T12", "name": "CNMG roughing", "kind": "turn", "material": "carbide"}})]), []),
    (NS(stop_reason="tool_use", content=[block(type="tool_use", id="t4", name="cutting_data", input={"material": "c45"})]), []),
    (NS(stop_reason="end_turn", content=[block(type="text", text="Use 360 rpm.")]), ["Use 360 rpm."]),
]
fake = FakeClient(script)
a = agent.Agent(store, client_factory=lambda: fake)
code, r = a.post("chat", {"text": "C45 OD 125 mm, what speed?", "context": {"view": "lathe"}})
assert code == 200, r
s = a.sessions[r["session"]]
events = []
deadline = time.time() + 5
while time.time() < deadline:
    try:
        ev = s.events.get(timeout=0.2)
    except Exception:
        continue
    events.append(ev)
    if ev["type"] == "ui_call":
        assert ev["name"] == "cutting_data"
        a.post("ui_result", {"session": s.id, "id": ev["id"], "result": {"rpm": 360, "ap": 0.48}})
    if ev["type"] == "done":
        break
types = [e["type"] for e in events]
assert "done" in types and "error" not in types, events
# system prompt and tools sent; same prefix every call (cache friendly)
assert all(c["system"] == fake.calls[0]["system"] and c["tools"] == fake.calls[0]["tools"] for c in fake.calls)
assert fake.calls[0]["model"] == "claude-opus-5-5" and fake.calls[0]["fallbacks"] == "default"
assert not any("_ui" in t for t in fake.calls[0]["tools"])
# tool results in history: library, cutting data from the UI, the saved tool, invalid input reported as an error
msgs = s.messages
tr = [c for m in msgs if m["role"] == "user" for c in m["content"] if isinstance(c, dict) and c.get("type") == "tool_result"]
assert [t["tool_use_id"] for t in tr] == ["t1", "t2", "t3", "t4"], tr
assert json.loads(tr[1]["content"])["rpm"] == 360
assert any(t["id"] == "T12" and t["slot"] == "post" for t in store.tools()["tools"])
assert tr[3]["is_error"] and "missing kind" in tr[3]["content"]
assert msgs[0]["content"][0]["text"].startswith("<app_context>")
assert "".join(e.get("delta", "") for e in events if e["type"] == "text") == "Checking.Use 360 rpm."
# busy guard and error path keep history valid
fake2 = FakeClient([])
b = agent.Agent(store, client_factory=lambda: fake2)
code, r = b.post("chat", {"text": "hi"})
s2 = b.sessions[r["session"]]
evs = []
while True:
    ev = s2.events.get(timeout=2); evs.append(ev)
    if ev["type"] == "done": break
assert any(e["type"] == "error" for e in evs) and s2.messages == [], (evs, s2.messages)
assert "Known limits" in a.system and "keyway" in a.system
# every operation and every tool kind of the app is known to the assistant, with the words of the screens
ops = json.load(open(os.path.join(server.STATIC, "data", "ops.json")))
for k, o in ops.items():
    assert f"- {k}: {o['name']}." in a.system, k
    for p in o["params"]:
        assert f"{p[0]} ({p[1]}" in a.system, (k, p[0])
    assert set(o.get("toolKinds") or []) <= set(agent.POST_KINDS + agent.TAIL_KINDS), k
used = {(t["slot"], t["kind"]) for t in json.load(open(os.path.join(server.STATIC, "data", "tools-default.json")))["tools"]}
assert used <= {("post", k) for k in agent.POST_KINDS} | {("tail", k) for k in agent.TAIL_KINDS}
for old in ("wizard program", "tool library", "NanoELS", "blank", "Machine >"):
    assert old not in a.system and old not in a.local_prompt, old
assert "from the front (cutter along Z" in a.system and "RESET" in a.system
# tools: slot, needed sizes, touch-off is kept and never written
run = a._server_tool
def refused(tool, why):
    try:
        run("save_tool", {"tool": tool})
    except ValueError as e:
        assert why in str(e), e
    else:
        raise AssertionError(tool)
refused({"id": "T30", "kind": "drill", "dia": 5}, "tailstock")
refused({"id": "T30", "kind": "drill", "slot": "tail"}, "needs d")
refused({"id": "T30", "kind": "tap", "d": 8}, "needs pitch")
refused({"id": "T30", "kind": "die", "d": 8, "pitch": 1.25}, "needs od")
assert agent.check_tool({"id": "T31", "kind": "die", "d": 8, "pitch": 1.25, "od": 25}) is None
refused({"id": "T30", "kind": "bore", "slot": "tail", "dia": 8}, "one of")
run("save_tool", {"tool": {"id": "T30", "kind": "drill", "slot": "tail", "d": 9, "len": 80, "out": 90, "name": "Drill 9 mm", "material": "hss"}})
lib = store.tools(); n = len(lib["tools"]); at = [x["id"] for x in lib["tools"]].index("T1")
lib["tools"][at].update(offX=-1.5, offZ=0.25); store.save_tools(lib)
run("save_tool", {"tool": {"id": "T1", "kind": "turn", "name": "DCMT 55", "noseR": 0.4, "offX": 99, "example": True}})
t1 = store.tools()["tools"][at]
assert t1["id"] == "T1" and t1["offX"] == -1.5 and t1["offZ"] == 0.25 and "example" not in t1 and len(store.tools()["tools"]) == n, t1
# wear belongs to the operator; the drawing stays while holder and insert are the same, and is not sent to the model
lib = store.tools(); lib["tools"][at].update(holder="SCLCR 1212F09", insert="CCMT 09T304", seat="CC09T3", geo={"form": "C"}, ins={"f": [0.1, 0.2]}, wearX=-0.02); store.save_tools(lib)
seen = [t for t in run("get_tool_library", {})["tools"] if t["id"] == "T1"][0]
assert "geo" not in seen and "ins" not in seen and seen["seat"] == "CC09T3" and seen["wearX"] == -0.02
run("save_tool", {"tool": {"id": "T1", "kind": "turn", "name": "Rough", "insert": "CCMT 09T304", "noseR": 0.4, "wearX": 5}})
t1 = store.tools()["tools"][at]
assert t1["geo"] == {"form": "C"} and t1["ins"] and t1["wearX"] == -0.02 and t1["holder"] == "SCLCR 1212F09" and t1["offX"] == -1.5, t1
run("save_tool", {"tool": {"id": "T1", "kind": "turn", "name": "Rough", "insert": "CCMT 09T308", "noseR": 0.8}})
assert "ins" not in store.tools()["tools"][at] and store.tools()["tools"][at]["seat"] == "CC09T3"
for w in ("drillAngle", "sinkAngle", "height slide", "wear", "DRO"):
    assert w in a.system, w
# parts are not overwritten without the operator
part = {"title": "Pin", "material": "c45", "stock": {"d": 12, "len": 40}, "ops": []}
run("save_program", {"name": "pin", "program": dict(part)})
try:
    run("save_program", {"name": "pin", "program": dict(part, title="Other")})
    raise SystemExit("overwritten")
except ValueError as e:
    assert "exists" in str(e)
run("save_program", {"name": "pin", "program": dict(part, title="Other"), "replace": True})
assert store.get_program("pin")["title"] == "Other"
print(f"agent OK: {len(fake.calls)} model calls, {len(tr)} tool results, system prompt {len(a.system)} chars")
