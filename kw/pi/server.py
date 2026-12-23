#!/usr/bin/env python3
"""ELS app server on the Raspberry Pi: serves the web app and keeps programs, machine config and the tool library on the SD card.

    python3 kw/pi/server.py --port 8080 [--data ~/kw-programs] [--h5 ws://192.168.1.50:81] [--media /media]

Standard library only (the assistant additionally needs `pip install anthropic`). The browser talks to the H5 directly over
WebSocket; this server never moves the machine.

API
  GET/PUT    /api/config                 app settings (H5 address, assistant model, ...); the API key is write-only
  GET/PUT    /api/machine                lathe properties (defaults: static/data/machine-default.json)
  GET/PUT    /api/tools                  tool library (defaults: static/data/tools-default.json)
  GET        /api/programs               [{name, title, kind, material, updated}]
  GET/PUT/DELETE /api/programs/<name>    (PUT ?new=1 refuses to replace an existing one) wizard program (JSON) or G-code program ({kind:"gcode", gcode})
  GET        /api/usb                    G-code files on USB sticks under --media and uploaded files
  GET        /api/file?path=...          read one of those files
  POST       /api/upload?name=...        upload a G-code file from the browser (body = text)
  GET        /api/agent/status           is the assistant available (SDK, credentials)
  POST       /api/agent/chat             {session, text, context} -> starts a turn
  GET        /api/agent/events?session=  server-sent events for that session
  POST       /api/agent/ui_result        {session, id, result, is_error} answer to a UI tool call
  POST       /api/agent/reset            {session}
  GET        /api/local/status           local AI (small LLM, speech): installed, enabled, RAM, disk, temperature, download job
  POST       /api/local/install|cancel|enable|remove   {component: llm|stt|tts, choice, on, onlyIdle}
  POST       /api/voice/stt?lang=&busy=  audio (webm/ogg/wav) -> {text}
  POST       /api/voice/tts              {text, busy} -> audio/wav
"""
import argparse, json, os, re, shutil, time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import unquote, urlsplit, parse_qs

HERE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(HERE, "static")
NAME_RE = re.compile(r"^[A-Za-z0-9_-]{2,40}$")
GCODE_EXT = (".nc", ".ngc", ".gcode", ".gc", ".tap", ".txt", ".cnc")
DEFAULT_CONFIG = {"h5": "ws://nanoels.local:81", "agentModel": "claude-opus-5-5", "agentEffort": "medium", "units": "mm"}
SECRET_KEYS = ("anthropicApiKey",)
MAX_BODY = 4 << 20


def read_json(fp, default=None):
    try:
        with open(fp, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(fp, obj, private=False):
    tmp = fp + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    if private:
        os.chmod(tmp, 0o600)
    os.replace(tmp, fp)


TAIL_KINDS = ("centredrill", "reamer", "tap", "die", "endmill", "livecentre", "deadcentre")
TOOLS_VERSION = 2


def migrate_tools(t, defaults):
    """tools.json of an older version -> version 2. Nothing the owner typed is lost.

    Added: slot (post | tail), sharp for threading inserts (60 degree partial profile = sharp tip), and the example tools of the
    tailstock when there is none. An old kind "drill" or "mill" was always a live tool, so it stays in the tool post.
    Same rules as migrateTools() in static/api.js.
    """
    if not isinstance(t, dict) or not isinstance(t.get("tools"), list) or t.get("version", 1) >= TOOLS_VERSION:
        return t
    out = []
    for x in t["tools"]:
        x = dict(x)
        x.setdefault("slot", "tail" if x.get("kind") in TAIL_KINDS else "post")
        if x.get("kind") == "thread" and "sharp" not in x:
            code = f"{x.get('insert', '')} {x.get('name', '')}"
            x["sharp"] = bool(re.search(r"A[G]?\s?60|60\s?°|ground|HSS", code, re.I)) or not re.search(r"\d(\.\d+)?\s?ISO", code, re.I)
        for k in ("offX", "offZ"):
            if k in x and not isinstance(x[k], (int, float)):
                del x[k]
        out.append(x)
    ids = {x.get("id") for x in out}
    if not any(x["slot"] == "tail" for x in out):
        for d in defaults.get("tools", []):
            if d.get("slot") != "tail":
                continue
            d, n = dict(d), 20
            while d["id"] in ids:
                d["id"], n = f"T{n}", n + 1
            ids.add(d["id"])
            out.append(d)
    return {**t, "version": TOOLS_VERSION, "tools": out}


class Store:
    """Files on the SD card. Shared by the HTTP handler and the assistant's server-side tools."""

    def __init__(self, data_dir, media_dir, h5_override=None):
        self.data = data_dir
        self.media = media_dir
        self.h5_override = h5_override
        self.uploads = os.path.join(data_dir, "uploads")
        self.programs = os.path.join(data_dir, "programs")
        for d in (self.uploads, self.programs):
            os.makedirs(d, exist_ok=True)

    # settings
    def config(self, with_secrets=False):
        cfg = dict(DEFAULT_CONFIG)
        cfg.update(read_json(os.path.join(self.data, "config.json"), {}))
        if self.h5_override:
            cfg["h5"] = self.h5_override
        if not with_secrets:
            for k in SECRET_KEYS:
                cfg[k + "Set"] = bool(cfg.pop(k, ""))
        return cfg

    def save_config(self, body):
        cfg = self.config(with_secrets=True)
        for k in list(DEFAULT_CONFIG) + list(SECRET_KEYS):
            if k in body:
                cfg[k] = body[k]
        write_json(os.path.join(self.data, "config.json"), cfg, private=True)
        return self.config()

    def machine(self):
        return read_json(os.path.join(self.data, "machine.json")) or read_json(os.path.join(STATIC, "data", "machine-default.json"), {})

    def save_machine(self, m):
        if not isinstance(m, dict) or "spindle" not in m:
            raise ValueError("machine config needs a spindle section")
        write_json(os.path.join(self.data, "machine.json"), m)
        return m

    def tools(self):
        fp = os.path.join(self.data, "tools.json")
        t, defaults = read_json(fp), read_json(os.path.join(STATIC, "data", "tools-default.json"), {"tools": []})
        if t is None:
            return defaults
        new = migrate_tools(t, defaults)
        if new is not t:                      # keep the old file once, then write the new one
            if not os.path.exists(fp + ".v1"):
                shutil.copyfile(fp, fp + ".v1")
            write_json(fp, new)
        return new

    def save_tools(self, t):
        if not isinstance(t, dict) or not isinstance(t.get("tools"), list):
            raise ValueError("expected {tools: [...]}")
        ids = [x.get("id") for x in t["tools"]]
        if len(ids) != len(set(ids)) or not all(isinstance(i, str) and i for i in ids):
            raise ValueError("every tool needs a unique id")
        t = {**migrate_tools(t, {}), "version": TOOLS_VERSION}
        write_json(os.path.join(self.data, "tools.json"), t)
        return t

    def materials(self):
        return read_json(os.path.join(STATIC, "data", "materials.json"), {"materials": []})

    # programs
    def prog_path(self, name):
        return os.path.join(self.programs, name + ".json") if NAME_RE.match(name or "") else None

    def list_programs(self):
        out = []
        for fn in os.listdir(self.programs):
            if not fn.endswith(".json"):
                continue
            p = read_json(os.path.join(self.programs, fn))
            if not isinstance(p, dict):
                continue
            out.append({"name": fn[:-5], "title": p.get("title", fn[:-5]), "kind": p.get("kind", "wizard"),
                        "material": p.get("material", ""), "updated": p.get("updated", 0)})
        out.sort(key=lambda p: -p["updated"])
        return out

    def get_program(self, name):
        fp = self.prog_path(name)
        return read_json(fp) if fp and os.path.exists(fp) else None

    def save_program(self, name, body, new=False):
        fp = self.prog_path(name)
        if fp and new and os.path.exists(fp):
            raise ValueError("name exists")   # the app asks: replace, or save under another name
        if not fp:
            raise ValueError("name: 2-40 characters a-z 0-9 - _")
        if not isinstance(body, dict):
            raise ValueError("program must be an object")
        body["name"] = name
        body["updated"] = int(time.time())
        write_json(fp, body)
        return {"ok": True, "name": name}

    def delete_program(self, name):
        fp = self.prog_path(name)
        if not fp or not os.path.exists(fp):
            return False
        trash = os.path.join(self.data, ".trash")
        os.makedirs(trash, exist_ok=True)
        shutil.move(fp, os.path.join(trash, f"{int(time.time())}-{os.path.basename(fp)}"))
        return True

    # USB sticks and uploads
    def usb_files(self):
        out = []
        for kind, root in (("usb", self.media), ("upload", self.uploads)):
            if not root or not os.path.isdir(root):
                continue
            base_depth = root.rstrip("/").count("/")
            for dirpath, dirs, files in os.walk(root, followlinks=False):
                dirs[:] = [d for d in dirs if not d.startswith(".")]
                if dirpath.count("/") - base_depth >= 4:
                    dirs[:] = []
                for fn in files:
                    if fn.lower().endswith(GCODE_EXT) and not fn.startswith("."):
                        fp = os.path.join(dirpath, fn)
                        try:
                            st = os.stat(fp)
                        except OSError:
                            continue
                        out.append({"path": fp, "name": fn, "source": kind, "size": st.st_size, "mtime": int(st.st_mtime),
                                    "dir": os.path.relpath(dirpath, root)})
        out.sort(key=lambda f: -f["mtime"])
        return out[:300]

    def read_file(self, path):
        real = os.path.realpath(path)
        allowed = [os.path.realpath(r) for r in (self.media, self.uploads) if r]
        if not any(real.startswith(a + os.sep) for a in allowed):
            raise PermissionError("only files on a USB stick or uploaded files")
        if os.path.getsize(real) > MAX_BODY:
            raise ValueError("file larger than 4 MB")
        with open(real, encoding="utf-8", errors="replace") as f:
            return f.read()

    def save_upload(self, name, text):
        safe = re.sub(r"[^A-Za-z0-9_.-]", "_", os.path.basename(name or "upload.nc"))[:60].lstrip(".") or "upload.nc"
        if not safe.lower().endswith(GCODE_EXT):
            safe += ".nc"
        fp = os.path.join(self.uploads, safe)
        with open(fp, "w", encoding="utf-8") as f:
            f.write(text)
        return {"path": fp, "name": safe}


class Handler(SimpleHTTPRequestHandler):
    store = None
    agent = None
    local = None

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=STATIC, **kw)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def guess_type(self, path):
        if str(path).endswith((".js", ".mjs")):
            return "text/javascript"
        return super().guess_type(path)

    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _raw(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_BODY:
            raise ValueError("request too large")
        return self.rfile.read(n)

    def _body(self):
        return json.loads(self._raw().decode() or "{}")

    def _route(self):
        u = urlsplit(self.path)
        return unquote(u.path), {k: v[0] for k, v in parse_qs(u.query).items()}

    def do_GET(self):
        path, q = self._route()
        s = self.store
        if path == "/api/config":
            return self._json(200, s.config())
        if path == "/api/machine":
            return self._json(200, s.machine())
        if path == "/api/tools":
            return self._json(200, s.tools())
        if path == "/api/programs":
            return self._json(200, s.list_programs())
        if path.startswith("/api/programs/"):
            p = s.get_program(path[len("/api/programs/"):])
            return self._json(200, p) if p is not None else self._json(404, {"error": "no such program"})
        if path == "/api/usb":
            return self._json(200, {"media": s.media, "files": s.usb_files()})
        if path == "/api/file":
            try:
                return self._json(200, {"path": q.get("path", ""), "text": s.read_file(q.get("path", ""))})
            except (OSError, ValueError) as e:
                return self._json(400, {"error": str(e)})
        if path == "/api/agent/status":
            return self._json(200, self.agent.status() if self.agent else {"available": False, "reason": "assistant module not loaded"})
        if path == "/api/local/status":
            return self._json(200, self.local.status() if self.local else {"supported": False, "why": "module not loaded"})
        if path == "/api/agent/events":
            if not self.agent:
                return self._json(503, {"error": "assistant not available"})
            return self.agent.sse(self, q.get("session", ""))
        if path.startswith("/api/"):
            return self._json(404, {"error": "unknown endpoint"})
        return super().do_GET()

    def do_PUT(self):
        path, q = self._route()
        s = self.store
        try:
            body = self._body()
            if path == "/api/config":
                return self._json(200, s.save_config(body))
            if path == "/api/machine":
                return self._json(200, s.save_machine(body))
            if path == "/api/tools":
                return self._json(200, s.save_tools(body))
            if path.startswith("/api/programs/"):
                return self._json(200, s.save_program(path[len("/api/programs/"):], body, new=q.get("new") == "1"))
        except ValueError as e:
            return self._json(400, {"error": str(e)})
        return self._json(404, {"error": "unknown endpoint"})

    def do_POST(self):
        path, q = self._route()
        try:
            if path == "/api/upload":
                return self._json(200, self.store.save_upload(q.get("name", ""), self._raw().decode("utf-8", "replace")))
            if path.startswith("/api/local/") and self.local:
                b = self._body()
                act = path[len("/api/local/"):]
                if act == "install":
                    return self._json(200, self.local.install(b.get("component"), b.get("choice")))
                if act == "cancel":
                    return self._json(200, self.local.cancel_job())
                if act == "enable":
                    return self._json(200, self.local.enable(b.get("component"), b.get("on"), b.get("onlyIdle")))
                if act == "remove":
                    return self._json(200, self.local.remove(b.get("component")))
            if path == "/api/voice/stt" and self.local:
                try:
                    return self._json(200, self.local.stt(self._raw(), q.get("lang"), q.get("busy") == "1"))
                except RuntimeError as e:
                    return self._json(500, {"error": str(e)})
            if path == "/api/voice/tts" and self.local:
                b = self._body()
                try:
                    wav = self.local.tts(str(b.get("text", "")), bool(b.get("busy")))
                except (RuntimeError, OSError) as e:
                    return self._json(500, {"error": str(e)[:300]})
                self.send_response(200)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Content-Length", str(len(wav)))
                self.end_headers()
                self.wfile.write(wav)
                return
            if path.startswith("/api/agent/"):
                if not self.agent:
                    return self._json(503, {"error": "assistant not available"})
                code, obj = self.agent.post(path[len("/api/agent/"):], self._body())
                return self._json(code, obj)
        except ValueError as e:
            return self._json(400, {"error": str(e)})
        return self._json(404, {"error": "unknown endpoint"})

    def do_DELETE(self):
        path, _ = self._route()
        if path.startswith("/api/programs/"):
            ok = self.store.delete_program(path[len("/api/programs/"):])
            return self._json(200 if ok else 404, {"ok": True} if ok else {"error": "no such program"})
        return self._json(404, {"error": "unknown endpoint"})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--data", default=os.path.expanduser("~/kw-programs"))
    ap.add_argument("--media", default="/media", help="where USB sticks are mounted")
    ap.add_argument("--ai-dir", default=os.path.expanduser("~/kw-ai"), help="folder for optional local models")
    ap.add_argument("--h5", default=None, help="H5 WebSocket address, e.g. ws://192.168.1.50:81 (overrides settings)")
    args = ap.parse_args()
    os.makedirs(args.data, exist_ok=True)
    Handler.store = Store(args.data, args.media, args.h5)
    try:
        import localai
        Handler.local = localai.LocalAI(Handler.store, args.ai_dir)
    except Exception as e:  # optional
        print(f"local AI disabled: {e}", flush=True)
    try:
        import agent
        Handler.agent = agent.Agent(Handler.store, localai=Handler.local)
    except Exception as e:  # the app works without the assistant
        print(f"assistant disabled: {e}", flush=True)
    srv = ThreadingHTTPServer((args.host, args.port), Handler)
    srv.daemon_threads = True
    print(f"ELS Pi app: http://{args.host}:{args.port}  data: {args.data}  usb: {args.media}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
