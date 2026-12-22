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
        input={"tool": {"id": "T9", "name": "CNMG roughing", "kind": "turn", "material": "carbide"}})]), []),
    (NS(stop_reason="tool_use", content=[block(type="tool_use", id="t4", name="cutting_data", input={"material": "c45"})]), []),
    (NS(stop_reason="end_turn", content=[block(type="text", text="Use 360 rpm.")]), ["Use 360 rpm."]),
]
fake = FakeClient(script)
a = agent.Agent(store, client_factory=lambda: fake)
code, r = a.post("chat", {"text": "C45 OD 125 mm, what speed?", "context": {"view": "run"}})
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
assert any(t["id"] == "T9" for t in store.tools()["tools"])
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
print(f"agent OK: {len(fake.calls)} model calls, {len(tr)} tool results, system prompt {len(a.system)} chars")
