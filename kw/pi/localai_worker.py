"""Speech worker, runs inside ~/kw-ai/venv (started by localai.py with low priority).
Reads one JSON request per line on stdin, answers one JSON line on stdout. Keeps the Whisper model loaded until stopped."""
import json, sys

_models = {}


def model(name, root):
    if name not in _models:
        from faster_whisper import WhisperModel
        _models.clear()  # one model in memory
        _models[name] = WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=2, download_root=root)
    return _models[name]


for line in sys.stdin:
    try:
        req = json.loads(line)
        if req["op"] == "load_stt":
            model(req["model"], req["dir"])
            out = {"ok": True}
        elif req["op"] == "stt":
            segs, info = model(req["model"], req["dir"]).transcribe(req["path"], language=req.get("lang"), beam_size=1, vad_filter=True)
            out = {"text": " ".join(s.text.strip() for s in segs).strip(), "lang": info.language}
        else:
            out = {"error": "unknown op"}
    except Exception as e:  # reported to the app
        out = {"error": f"{type(e).__name__}: {e}"[:300]}
    sys.stdout.write(json.dumps(out) + "\n")
    sys.stdout.flush()
