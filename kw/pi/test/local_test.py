"""python3 kw/pi/test/local_test.py : local LLM loop against a fake Ollama server, guards (no downloads)."""
import json, os, sys, tempfile, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server, agent, localai

calls = []
class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        calls.append(body)
        self.send_response(200); self.end_headers()
        if len(calls) == 1:
            lines = [{"message": {"role": "assistant", "content": "", "tool_calls": [{"function": {"name": "get_machine", "arguments": {}}}]}, "done": True}]
        else:
            lines = [{"message": {"role": "assistant", "content": "About "}}, {"message": {"role": "assistant", "content": "360 rpm."}, "done": True}]
        for l in lines: self.wfile.write((json.dumps(l) + "\n").encode())

srv = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
threading.Thread(target=srv.serve_forever, daemon=True).start()
tmp = tempfile.mkdtemp()
store = server.Store(tmp, tmp)
la = localai.LocalAI(store, os.path.join(tmp, "ai"))
# guards: off until downloaded and enabled
try: la.guard("llm"); raise SystemExit("guard should refuse")
except ValueError as e: assert "off" in str(e)
try: la.enable("llm", True); raise SystemExit("enable should refuse")
except ValueError as e: assert "download" in str(e)
st = la._state(); st["llm"] = "qwen2.5:1.5b"; la._save_state(st)
la.enable("llm", True, only_idle=True)
try: la.guard("llm", els_busy=True); raise SystemExit("busy guard")
except ValueError as e: assert "ELS" in str(e)
la.llm_url = lambda busy=False: (f"http://127.0.0.1:{srv.server_port}/api/chat", la.guard("llm", busy))
a = agent.Agent(store, localai=la)
code, r = a.post("chat", {"text": "C45 OD 125?", "provider": "local"})
s = a.sessions[r["session"]]
evs = []
while True:
    ev = s.events.get(timeout=5); evs.append(ev)
    if ev["type"] == "done": break
assert not [e for e in evs if e["type"] == "error"], evs
assert "".join(e.get("delta", "") for e in evs if e["type"] == "text") == "About 360 rpm."
assert [m["role"] for m in s.local_messages] == ["user", "assistant", "tool", "assistant"]
assert calls[0]["tools"] and all(t["function"]["name"] in agent.LOCAL_TOOLS for t in calls[0]["tools"])
assert calls[0]["options"]["num_thread"] == 3 and calls[0]["messages"][0]["role"] == "system"
assert json.loads(s.local_messages[2]["content"])["spindle"]
print(f"local OK: {len(calls)} chat calls, {len(calls[0]['tools'])} tools offered, guards refuse when off/busy")
