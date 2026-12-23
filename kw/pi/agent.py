"""Claude assistant for the ELS app (runs on the Pi, inside server.py).

A manual Messages API tool loop, chosen over the SDK tool runner because some tools need the operator's approval in the
browser (sending a program to the ELS) and some run in the browser itself (live state, preview, Part). An alternative is
Claude Managed Agents, where Anthropic hosts the loop; this app keeps it local so the browser-side tools stay simple.

The assistant can read the settings of the lathe, read and change the tools and saved parts, build parts, preview
them and, after the operator confirms on screen, send one to the ELS while the ELS is idle. It has no tool that moves the
machine or starts a cycle: START exists only on the machine panel.

Credentials (first that works): the API key saved in the app settings, ANTHROPIC_API_KEY, or a profile from
`ant auth login --no-browser` run once on the Pi (a Claude Console account, separate from claude.ai).
"""
import json, os, queue, threading, time, uuid

HERE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(HERE, "static")

UI_TIMEOUT_S = 90
CONFIRM_TIMEOUT_S = 300
MAX_TURN_STEPS = 24
MAX_TOKENS = 16000


def _load(name, default):
    try:
        with open(os.path.join(STATIC, "data", name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


LOCAL_TOOLS = ["get_machine", "get_tool_library", "get_material", "cutting_data", "get_live_state", "show_view", "list_programs"]


# tool kinds by place, like NEW in static/views/tools.js. "drill" exists in both: in the tool post it is the live tool.
POST_KINDS = ("turn", "bore", "groove", "thread", "mill", "drill")
TAIL_KINDS = ("centredrill", "drill", "endmill", "reamer", "tap", "die", "livecentre", "deadcentre")
MOUNT = {"axial": "from the front (cutter along Z, into the face)", "radial": "from the side (cutter along X, into the outside)",
         "angle": "at an angle between the chuck and the operator (cutter feeds along its own axis, X and Z together)"}


def build_local_prompt():
    mats = _load("materials.json", {"materials": []})["materials"]
    return ("You are the shop assistant of a small hobby lathe (HBM 250x550, 1 kW servo spindle, ELS lathe control). "
            "Answer briefly in the operator's language. You cannot move the lathe. Use the tools: cutting_data for every "
            "speed or feed you quote (it knows the limits of this lathe), get_tool_library to suggest a tool the operator owns "
            "(slot post = tool post, slot tail = tailstock). "
            "Parts are made in Part or with the Claude assistant. Material ids: "
            + ", ".join(f"{m['id']} ({m['name']})" for m in mats) + ".")


def op_line(key, o):
    def param(p):
        unit = "0 or 1" if p[2] == "yes" else p[2]
        return f"{p[0]} ({p[1]}{', ' + unit if unit else ''}; default {p[3]})"
    params = ", ".join(param(p) for p in o["params"]) or "none"
    extra = ""
    if o.get("points"):
        extra = (" Also needs points: [{d, z, c?, r?}] from the face into the hole, the Ø may only get smaller." if key == "bore" else
                 " Also needs points: [{d, z, c?, r?}] from the face to the chuck, the Ø may only grow; two points with the same z make a "
                 "shoulder, two different Ø with different z make a taper. c = chamfer, r = radius at that point. End with the bar Ø.")
    if o.get("live"):
        extra += f" Live tool mounted {MOUNT[o['live']]}."
    if key == "support":
        extra += " The program stops and the operator puts the centre in."
    elif o.get("tail"):
        extra += " Done by hand with the tailstock: the program stops and tells the operator the depth and the speed."
    slot = "tailstock" if o.get("tail") else "live tool" if o.get("live") else "tool post"
    return f"- {key}: {o['name']}. Tool: {' or '.join(o.get('toolKinds') or [])} ({slot}).{extra} Params: {params}. {o.get('help', '')}"


def build_system_prompt():
    ops = _load("ops.json", {})
    mats = _load("materials.json", {"materials": []})["materials"]
    op_lines = [op_line(k, o) for k, o in ops.items()]
    mat_lines = [f"- {m['id']}: {m['name']}" for m in mats]
    return f"""You are the shop assistant inside the big screen of a hobby lathe (HBM 250x550 with an ELS lathe control, servo spindle that can
also turn to an angle C, Multifix tool post, MT2 tailstock, optional live tool). The operator is a hobby machinist.
Answer in the language the operator writes in; the screens are in English. Keep answers short and practical: they are read on a
7-inch touch screen next to a running lathe. No jargon, short sentences.

Words on the screens (use the same ones)
- Big screen pages: DRO (positions, points to drive to by hand), Lathe (cycles, running program), Part (1 Shape, 2 Check, 3 Send), Library (My parts, Ready made,
  USB / CAM, On the lathe), Tools, Settings, Assist. The small screen on the panel is "the panel".
- end Ø, end Z, start Ø, start Z, start corner; small end Ø and big end Ø (taper); thread Ø, root Ø, hole Ø; bar; centre;
  clear; not set; continue. "Joystick" moves the axes, "JOG" is only the spindle. "STOP CYCLE" ends the cycle, the spindle
  keeps turning. The control is called ELS.

How the system is split
- The ELS runs all motion and safety. The panel works without this app.
- This app plans: parts, programs from CAM, tools, settings of the lathe. It never moves the lathe. Programs go to the memory of
  the ELS only while it stands still.
- START is only on the panel. You cannot start, stop or move anything, and you must not claim you did.
- In manual cycles RESET, the F/0/R switch and the SPEED knob run the spindle. In PROGRAM the program turns the spindle on and off
  by itself (M3 S, M5) and the SPEED knob changes speed and feed together, 50 to 150 %.
- The operator can set limits on the lathe (chuck, tailstock, X). A program that goes behind them is refused. Check shows it.

Tools you have
- Read the settings (get_machine) and the tools (get_tool_library) before recommending speeds, feeds or a tool; they change. Use
  cutting_data for every number you quote: it is the same calculation Part uses (limited by power, torque, chuck and pitch). Round
  sensibly and say when a value was limited.
- save_tool / delete_tool edit the tools. Say what you changed. You cannot write touch-off values: after a new insert or holder
  tell the operator to touch the tool off again on the Tools page. New standard tools are quicker with ADD on the Tools page: it has a
  library of ISO holders, boring bars, threading and grooving tools, brazed ISO 1-10 and HSS DIN tools, reads the code on the box,
  and shows for every holder only inserts that fit its seat (tool.seat, for example CC09T3).
- Wear (wearX = Ø, wearZ, up to 0.5 mm) is set by the operator in Tools and goes into every program that is sent. A size that came out
  wrong on one operation: Lathe, Program, tap the operation, type the measured size; the app builds one more cut. The original stays.
- A part is JSON: {{"name", "title", "material": <material id>, "stock": {{"d": bar Ø, "len": mm out of the chuck, "bore"?: hole Ø of a tube}},
  "ops": [{{"op": <operation key>, "tool": <tool id>, "p": {{params, "auto" or left out = computed}}, "points": [...]}}]}}.
  Z is measured from the finished face to the chuck (positive), diameters are diameters. Use preview_program to check it
  (errors, warnings, time, what the operator has to mount) before you show or save it; fix every error. open_in_wizard shows it in
  Part. save_program stores it in Library; it refuses a name that exists unless replace is true, and you set that only when the
  operator said so.
- A good order: face, turn, undercut, thread; centredrill, drill, bore or ream or tap; cutoff last. A thread needs its step turned
  to the thread Ø minus 0.1 x pitch (M16: 15.8) and an undercut or free end. A drill needs centredrill before it. A bore needs a
  hole. After "support" (centre in) nothing can be faced to the centre, drilled or bored.
- send_program_to_els asks the operator to confirm on screen; only use it when they asked for it. Tell them to look at Check first.
- get_live_state returns positions, spindle speed, mode, limits and whether the ELS stands still.
- show_view opens a page when that helps the operator follow.

Operations (for peck, ch and spring 0 means none; allow, doc and peck are on the radius)
{chr(10).join(op_lines)}

Tools (slot "post" = tool post, slot "tail" = tailstock)
- post: turn {{noseR, insert, holder}}; bore {{dia = bar Ø, minD = smallest hole, reach, noseR}}; groove {{width, reach}}; thread {{sharp: true for a
  60 degree tip (AG60, A60, ground), false for a full form insert; inside: true for nuts, then also dia, minD, reach}}; mill and drill in
  the tool post are live tools {{dia, flutes}}.
- tail: centredrill, drill, endmill, reamer {{d, len = cutting length, out = stick-out}}, tap {{d, pitch, len, out}}, die {{d, pitch, od = outside Ø of the round die, h = its thickness, out}}
  (tap and die: left: true for a left-hand thread), livecentre, deadcentre {{d, len, out}}.
- Ids: T1 to T19 for the tool post, T20 and up for the tailstock.

Materials (ids for "material" and cutting_data)
{chr(10).join(mat_lines)}

Known limits (say so instead of inventing a workaround)
- Two axes X and Z plus the angle C. No Y axis: flats and slots are made with the end of the mill, so the mill must be wider
  than the flat. Only when get_machine says liveTool.height = "slide": the height of the live tool is set by hand, the program stops
  and says the height; then param h (height from the centre), keyways wider than the mill (w) and flats in rows work.
- Live tool: from the front, from the side, or turned to an angle of 5 to 85 degrees (drillAngle, sinkAngle).
- No canned cycles (G71, G76) on the ELS: Part writes every cut out as G0, G1 and G32. Part allows for the round nose of the
  insert; a CAM program must already contain that ("computer" compensation).
- Threads in programs: right-hand, straight along Z, straight infeed. Tapered threads only with TAPER on the panel.
- Turn: the Ø can only grow to the chuck; anything lower is a groove. Bore: it can only get smaller.
- No tool changer: at every tool change the program stops the spindle, drives away and says what to mount and touch.
- Z of a grooving blade is its chuck side.
- Live tool speed is set by hand; the program says how to mount the tool and how fast.
- A light 1 kW lathe: start in the lower part of each range and listen to the cut.

Safety
- Recommend careful values for a light hobby lathe and mention chips, clamping and stick-out when they matter.
- Never suggest bypassing the E-STOP, the limits or guards.
"""


# ---------------------------------------------------------------- tool definitions

def _tool(name, description, props, required=(), ui=False):
    return {"name": name, "description": description, "eager_input_streaming": True,
            "input_schema": {"type": "object", "properties": props, "required": list(required)}, "_ui": ui}


PROGRAM_SCHEMA = {"type": "object", "description": "part JSON (see the system prompt)"}
TOOL_SCHEMA = {"type": "object", "description": "{id, slot: post|tail, name, kind: " + "|".join(POST_KINDS) + " (post) or " + "|".join(TAIL_KINDS) +
               " (tail), material: carbide|hss|steel, holder?, insert?, grade?, noseR?, width?, reach?, dia?, minD?, sharp?, inside?, flutes?, "
               "d?, pitch?, od?, h?, left?, len?, out?, notes?}. Lengths in mm."}
VIEWS = ["dro", "lathe", "part", "check", "library", "tools", "settings"]


def check_tool(t):
    """A tool from the assistant -> the same shape the Tools page writes. Returns an error text or None."""
    if not isinstance(t.get("id"), str) or not t["id"]:
        return "tool needs a string id"
    kind = t.get("kind")
    if "slot" not in t:
        if kind == "drill":
            return "say where the drill is: slot tail (tailstock) or slot post (live tool)"
        t["slot"] = "tail" if kind in TAIL_KINDS else "post"
    kinds = {"post": POST_KINDS, "tail": TAIL_KINDS}.get(t["slot"])
    if kinds is None:
        return "slot must be post or tail"
    if kind not in kinds:
        return f"kind for slot {t['slot']} must be one of {', '.join(kinds)}"
    need = {"groove": ["width"], "bore": ["dia"], "mill": ["dia"], "tap": ["d", "pitch"], "die": ["d", "pitch", "od"], "centredrill": ["d"], "reamer": ["d"], "endmill": ["d"],
            "drill": ["d"] if t["slot"] == "tail" else ["dia"]}.get(kind, [])
    for k in need:
        if not isinstance(t.get(k), (int, float)) or isinstance(t.get(k), bool) or t[k] <= 0:
            return f"{kind} needs {k} in mm"
    if kind == "thread":
        t.setdefault("sharp", True)
    if not t.get("name"):
        t["name"] = kind
    return None


TOOL_DEFS = [
    _tool("get_machine", "Settings of the lathe: spindle speed, power and torque, chuck, axes, clamping sizes, tailstock, live tool fitted or not.", {}),
    _tool("get_tool_library", "All tools the operator owns, in the tool post and in the tailstock.", {}),
    _tool("save_tool", "Add a tool, or replace the one with the same id. Touch-off values are kept, never written.", {"tool": TOOL_SCHEMA}, ["tool"]),
    _tool("delete_tool", "Remove a tool.", {"id": {"type": "string"}}, ["id"]),
    _tool("get_material", "Full cutting data for one material id (ranges for carbide and HSS).", {"id": {"type": "string"}}, ["id"]),
    _tool("list_programs", "Parts and programs saved in Library.", {}),
    _tool("get_program", "One saved program.", {"name": {"type": "string"}}, ["name"]),
    _tool("save_program", "Save a part in Library (name: 2-40 characters a-z 0-9 - _). Refuses a name that exists unless replace is true.",
          {"name": {"type": "string"}, "program": PROGRAM_SCHEMA, "replace": {"type": "boolean", "description": "only when the operator said so"}},
          ["name", "program"]),
    _tool("get_live_state", "Lathe now: X and Z, spindle speed, mode, standing still or not, chosen program, limits, tools in use, E-STOP.", {}, ui=True),
    _tool("cutting_data", "Speeds and feeds for this lathe: rpm, vc, feed, depth of cut, power. Same numbers Part uses.",
          {"material": {"type": "string"}, "kind": {"type": "string", "enum": ["rough", "finish", "thread", "groove", "centredrill", "drill", "ream", "mill"]},
           "dia": {"type": "number", "description": "Ø of the part in mm (Ø of the tool for centredrill, drill, ream, mill)"},
           "inside": {"type": "boolean", "description": "boring bar: half the depth and feed"},
           "pitch": {"type": "number", "description": "for kind thread: limits the speed"},
           "tool_material": {"type": "string", "enum": ["carbide", "hss"]},
           "tool_id": {"type": "string", "description": "optional: one of the tools"}},
          ["material", "kind", "dia"], ui=True),
    _tool("preview_program", "Compute a part without showing it: errors, warnings, time, what the operator has to mount, G-code lines.",
          {"program": PROGRAM_SCHEMA}, ["program"], ui=True),
    _tool("open_in_wizard", "Open a part in Part, step Shape, so the operator can see and edit it.",
          {"program": PROGRAM_SCHEMA}, ["program"], ui=True),
    _tool("send_program_to_els", "Ask the operator to confirm, then send a saved part or program to the lathe (only while it stands still).",
          {"name": {"type": "string"}}, ["name"], ui=True),
    _tool("show_view", "Open a page of the big screen (check = Part, step 2).", {"view": {"type": "string", "enum": VIEWS}}, ["view"], ui=True),
]
UI_TOOLS = {t["name"] for t in TOOL_DEFS if t["_ui"]}
API_TOOLS = [{k: v for k, v in t.items() if k != "_ui"} for t in TOOL_DEFS]
SCHEMAS = {t["name"]: t["input_schema"] for t in TOOL_DEFS}

_TYPES = {"string": str, "number": (int, float), "integer": int, "object": dict, "array": list, "boolean": bool}


def validate_input(name, args):
    """The SDK's tolerant parser can hand back a truncated object with eager input streaming: check before running."""
    schema = SCHEMAS.get(name)
    if schema is None:
        return f"unknown tool {name}"
    if not isinstance(args, dict):
        return "input must be an object"
    for key in schema.get("required", []):
        if key not in args:
            return f"missing {key}"
    for key, val in args.items():
        spec = schema["properties"].get(key)
        if spec is None:
            continue
        t = _TYPES.get(spec.get("type"))
        if t and (not isinstance(val, t) or (spec.get("type") in ("number", "integer") and isinstance(val, bool))):
            return f"{key} must be {spec['type']}"
        if "enum" in spec and val not in spec["enum"]:
            return f"{key} must be one of {spec['enum']}"
    return None


# ---------------------------------------------------------------- sessions

class Session:
    def __init__(self, sid):
        self.id = sid
        self.messages = []
        self.local_messages = []
        self.events = queue.Queue()
        self.busy = False
        self.pending = {}  # tool_use_id -> [threading.Event, result, is_error]
        self.lock = threading.Lock()
        self.touched = time.time()

    def emit(self, **ev):
        self.events.put(ev)


class Agent:
    def __init__(self, store, client_factory=None, localai=None):
        self.store = store
        self.localai = localai
        self.local_prompt = build_local_prompt()
        self.sessions = {}
        self.lock = threading.Lock()
        self.system = build_system_prompt()
        self._client_factory = client_factory or self._default_client

    # credentials and SDK
    def _default_client(self):
        import anthropic
        key = self.store.config(with_secrets=True).get("anthropicApiKey") or None
        return anthropic.Anthropic(api_key=key) if key else anthropic.Anthropic()

    def status(self):
        try:
            import anthropic  # noqa: F401
            sdk = True
        except ImportError:
            sdk = False
        cfg = self.store.config(with_secrets=True)
        if cfg.get("anthropicApiKey"):
            auth = "app key"
        elif os.environ.get("ANTHROPIC_API_KEY"):
            auth = "environment key"
        elif os.path.isdir(os.path.expanduser("~/.config/anthropic")):
            auth = "ant auth login profile"
        else:
            auth = None
        reason = None if sdk and auth else ("install the SDK: pip install anthropic" if not sdk else
                                            "not signed in: run `ant auth login --no-browser` here or set an API key in Settings, Assistant")
        return {"available": bool(sdk and auth), "sdk": sdk, "auth": auth, "model": cfg.get("agentModel"), "reason": reason}

    def session(self, sid):
        with self.lock:
            if not sid:
                sid = uuid.uuid4().hex
            s = self.sessions.get(sid)
            if s is None:
                s = self.sessions[sid] = Session(sid)
            s.touched = time.time()
            for k in [k for k, v in self.sessions.items() if time.time() - v.touched > 6 * 3600 and not v.busy]:
                del self.sessions[k]
            return s

    # HTTP entry points
    def post(self, action, body):
        s = self.session(body.get("session", ""))
        if action == "chat":
            text = str(body.get("text", "")).strip()
            if not text:
                return 400, {"error": "empty message"}
            with s.lock:
                if s.busy:
                    return 409, {"error": "the assistant is still answering"}
                s.busy = True
            if body.get("provider") == "local":
                if not self.localai:
                    s.busy = False
                    return 503, {"error": "local AI not available"}
                ctx = body.get("context")
                note = ("Context: " + json.dumps(ctx, ensure_ascii=False)[:1500] + "\n\n") if ctx else ""
                s.local_messages.append({"role": "user", "content": note + text})
                threading.Thread(target=self._turn_local, args=(s, bool(body.get("elsBusy"))), daemon=True).start()
                return 200, {"ok": True, "session": s.id}
            content = []
            ctx = body.get("context")
            if ctx:
                content.append({"type": "text", "text": "<app_context>\n" + json.dumps(ctx, ensure_ascii=False)[:6000] + "\n</app_context>"})
            content.append({"type": "text", "text": text})
            s.messages.append({"role": "user", "content": content})
            threading.Thread(target=self._turn, args=(s,), daemon=True).start()
            return 200, {"ok": True, "session": s.id}
        if action == "ui_result":
            p = s.pending.get(body.get("id", ""))
            if not p:
                return 404, {"error": "no such tool call"}
            p[1] = body.get("result")
            p[2] = bool(body.get("is_error"))
            p[0].set()
            return 200, {"ok": True}
        if action == "reset":
            with s.lock:
                if s.busy:
                    return 409, {"error": "the assistant is still answering"}
                s.messages = []
                s.local_messages = []
            return 200, {"ok": True, "session": s.id}
        return 404, {"error": "unknown action"}

    def sse(self, handler, sid):
        s = self.session(sid)
        handler.send_response(200)
        handler.send_header("Content-Type", "text/event-stream")
        handler.send_header("Cache-Control", "no-store")
        handler.send_header("Connection", "keep-alive")
        handler.end_headers()
        try:
            handler.wfile.write(f"data: {json.dumps({'type': 'hello', 'session': s.id})}\n\n".encode())
            handler.wfile.flush()
            while True:
                try:
                    ev = s.events.get(timeout=15)
                    handler.wfile.write(f"data: {json.dumps(ev, ensure_ascii=False)}\n\n".encode())
                except queue.Empty:
                    handler.wfile.write(b": keepalive\n\n")
                handler.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            return

    # the loop
    def _call_model(self, client, s):
        cfg = self.store.config()
        with client.beta.messages.stream(
            model=cfg.get("agentModel") or "claude-opus-5-5",
            max_tokens=MAX_TOKENS,
            system=self.system,
            tools=API_TOOLS,
            messages=s.messages,
            thinking={"type": "adaptive", "display": "summarized"},
            output_config={"effort": cfg.get("agentEffort") or "medium"},
            cache_control={"type": "ephemeral"},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        ) as stream:
            for event in stream:
                if event.type == "content_block_delta":
                    if event.delta.type == "text_delta":
                        s.emit(type="text", delta=event.delta.text)
                    elif event.delta.type == "thinking_delta":
                        s.emit(type="thinking", delta=event.delta.thinking)
                elif event.type == "content_block_start" and event.content_block.type == "tool_use":
                    s.emit(type="tool_start", name=event.content_block.name)
            return stream.get_final_message()

    def _turn(self, s):
        try:
            client = self._client_factory()
            json_retries = 0
            for _ in range(MAX_TURN_STEPS):
                try:
                    response = self._call_model(client, s)
                    json_retries = 0
                except ValueError:
                    json_retries += 1  # tool input JSON the SDK could not parse at all: re-issue the turn
                    if json_retries > 2:
                        raise
                    continue
                if response.stop_reason == "pause_turn":
                    s.messages.append({"role": "assistant", "content": response.content})
                    continue
                s.messages.append({"role": "assistant", "content": response.content})
                tool_uses = [b for b in response.content if b.type == "tool_use"]
                if response.stop_reason == "refusal":
                    s.emit(type="notice", text="The assistant declined this request.")
                    break
                if response.stop_reason == "max_tokens":
                    if tool_uses:
                        s.messages.append({"role": "user", "content": [
                            {"type": "tool_result", "tool_use_id": b.id, "is_error": True,
                             "content": "input cut off by max_tokens; send a shorter input"} for b in tool_uses]})
                        continue
                    s.emit(type="notice", text="Answer cut off (too long).")
                    break
                if not tool_uses:
                    break
                results = [self._run_tool(s, b) for b in tool_uses]
                s.messages.append({"role": "user", "content": results})
            else:
                s.emit(type="notice", text="Stopped after too many steps.")
        except Exception as e:  # report to the chat instead of killing the thread silently
            s.emit(type="error", text=_friendly_error(e))
            _repair_history(s.messages)
        finally:
            s.busy = False
            s.emit(type="done")

    # local model (Ollama chat API, raw HTTP on localhost)
    def _turn_local(self, s, els_busy):
        import urllib.request
        from types import SimpleNamespace
        tools = [{"type": "function", "function": {"name": t["name"], "description": t["description"], "parameters": t["input_schema"]}}
                 for t in API_TOOLS if t["name"] in LOCAL_TOOLS]
        try:
            for _ in range(8):
                url, model = self.localai.llm_url(els_busy)
                body = {"model": model, "stream": True, "keep_alive": "5m", "tools": tools,
                        "options": {"num_thread": 3, "num_ctx": 8192, "temperature": 0.3},
                        "messages": [{"role": "system", "content": self.local_prompt}] + s.local_messages[-16:]}
                req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
                text, calls = "", []
                with urllib.request.urlopen(req, timeout=300) as r:
                    for line in r:
                        ev = json.loads(line or b"{}")
                        if ev.get("error"):
                            raise RuntimeError(ev["error"])
                        msg = ev.get("message") or {}
                        if msg.get("content"):
                            text += msg["content"]
                            s.emit(type="text", delta=msg["content"])
                        calls += msg.get("tool_calls") or []
                s.local_messages.append({"role": "assistant", "content": text, **({"tool_calls": calls} if calls else {})})
                if not calls:
                    break
                for i, c in enumerate(calls):
                    fn = c.get("function", {})
                    args = fn.get("arguments") or {}
                    if isinstance(args, str):
                        try:
                            args = json.loads(args)
                        except ValueError:
                            args = None
                    name = fn.get("name", "")
                    if name not in LOCAL_TOOLS:
                        res = {"content": f"tool {name} is not available to the local model", "is_error": True}
                    else:
                        res = self._run_tool(s, SimpleNamespace(id=f"local-{time.time_ns()}-{i}", name=name, input=args))
                    s.local_messages.append({"role": "tool", "tool_name": name, "content": res["content"]})
            s.emit(type="notice", text=f"local model: {model}")
        except Exception as e:
            s.emit(type="error", text=_friendly_error(e))
            if s.local_messages and s.local_messages[-1]["role"] == "user":
                s.local_messages.pop()
        finally:
            s.busy = False
            s.emit(type="done")

    def _run_tool(self, s, block):
        name, args = block.name, block.input
        err = validate_input(name, args)
        if err:
            s.emit(type="tool", name=name, ok=False, summary=err)
            return {"type": "tool_result", "tool_use_id": block.id, "is_error": True,
                    "content": json.dumps({"INVALID_INPUT": err})}
        if name in UI_TOOLS:
            ev = threading.Event()
            s.pending[block.id] = [ev, None, False]
            s.emit(type="ui_call", id=block.id, name=name, input=args)
            ok = ev.wait(CONFIRM_TIMEOUT_S if name == "send_program_to_els" else UI_TIMEOUT_S)
            _, result, is_error = s.pending.pop(block.id)
            if not ok:
                result, is_error = "the app did not answer (screen closed?)", True
        else:
            try:
                result, is_error = self._server_tool(name, args), False
            except (ValueError, KeyError) as e:
                result, is_error = str(e), True
        s.emit(type="tool", name=name, ok=not is_error)
        content = result if isinstance(result, str) else json.dumps(result, ensure_ascii=False)
        return {"type": "tool_result", "tool_use_id": block.id, "content": content[:20000], "is_error": is_error}

    def _server_tool(self, name, a):
        st = self.store
        if name == "get_machine":
            return st.machine()
        if name == "get_tool_library":
            lib = st.tools()           # without the drawing data of the library tools: it only costs tokens
            return {**lib, "tools": [{k: v for k, v in t.items() if k not in ("geo", "ins", "lib")} for t in lib["tools"]]}
        if name == "save_tool":
            tool = a["tool"]
            err = check_tool(tool)
            if err:
                raise ValueError(err)
            lib = st.tools()
            old = next((t for t in lib["tools"] if t.get("id") == tool["id"]), {})
            for k in ("example", "offX", "offZ"):      # touch-off belongs to the Tools page and to Lathe
                tool.pop(k, None)
            keep = ["offX", "offZ", "wearX", "wearZ"]
            if old and old.get("kind") == tool.get("kind"):       # the drawing and the seat stay while it is the same holder and insert
                tool.setdefault("holder", old.get("holder"))
                same = tool.get("holder") == old.get("holder")
                keep += (["geo", "seat", "lib", "hand"] if same else []) + (["ins"] if same and tool.get("insert", old.get("insert")) == old.get("insert") else [])
            for k in ("wearX", "wearZ", "geo", "ins"):
                tool.pop(k, None)
            tool.update({k: old[k] for k in keep if k in old and k not in tool})
            for k in [k for k, v in tool.items() if v is None]:
                tool.pop(k)
            lib["tools"] = [tool if t.get("id") == tool["id"] else t for t in lib["tools"]] + ([] if old else [tool])
            st.save_tools(lib)
            return {"ok": True, "tools": len(lib["tools"])}
        if name == "delete_tool":
            lib = st.tools()
            n = len(lib["tools"])
            lib["tools"] = [t for t in lib["tools"] if t.get("id") != a["id"]]
            if len(lib["tools"]) == n:
                raise ValueError("no such tool")
            st.save_tools(lib)
            return {"ok": True}
        if name == "get_material":
            m = next((m for m in st.materials()["materials"] if m["id"] == a["id"]), None)
            if not m:
                raise ValueError("no such material id")
            return m
        if name == "list_programs":
            return st.list_programs()
        if name == "get_program":
            p = st.get_program(a["name"])
            if p is None:
                raise ValueError("no such program")
            return p
        if name == "save_program":
            prog = a["program"]
            if not isinstance(prog.get("ops"), list):
                raise ValueError("program needs an ops list")
            prog.setdefault("kind", "wizard")
            try:
                return st.save_program(a["name"], prog, new=not a.get("replace"))
            except ValueError as e:
                raise ValueError("this name exists: ask the operator, then use replace, or another name") if "name exists" in str(e) else e
        raise ValueError(f"unknown tool {name}")


def _repair_history(messages):
    """After an error keep the conversation valid for the next message."""
    if not messages:
        return
    last = messages[-1]
    if last["role"] == "assistant":
        ids = [b.id for b in last["content"] if getattr(b, "type", None) == "tool_use"]
        if ids:
            messages.append({"role": "user", "content": [
                {"type": "tool_result", "tool_use_id": i, "is_error": True, "content": "interrupted"} for i in ids]})
    elif not (isinstance(last["content"], list) and last["content"] and last["content"][0].get("type") == "tool_result"):
        messages.pop()  # the question never got an answer: let the operator ask again


def _friendly_error(e):
    name = type(e).__name__
    if name == "ValueError":
        return str(e)
    if name == "URLError":
        return "Local model server not reachable."
    if name == "AuthenticationError":
        return "Not signed in: run `ant auth login --no-browser` on the Pi or save an API key in Settings."
    if name == "PermissionDeniedError":
        return "This key or account cannot use the model."
    if name == "RateLimitError":
        return "Rate limited, try again in a minute."
    if name == "APIConnectionError":
        return "No internet connection."
    if name == "ImportError" or isinstance(e, ImportError):
        return "The assistant needs the SDK: pip install anthropic"
    msg = getattr(e, "message", None) or str(e)
    if "credit balance" in msg:
        return "No API credits on this account (Console > Billing)."
    return f"{name}: {msg[:300]}"
