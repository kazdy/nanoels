"""Optional local AI on the Pi: a small LLM (Ollama), speech to text (faster-whisper) and text to speech (Piper).

Nothing is installed until the operator presses Download in the app, and nothing runs until they switch it on.
Everything stays inside one folder (default ~/kw-ai) and runs as the app user, without sudo.

Keeping the Pi usable (it also drives the touch screen):
- one model at a time, low CPU priority (nice 15), at most 3 of the 4 cores for the LLM and 2 for speech;
- memory and disk are checked before download and before start; models unload after a few idle minutes;
- requests are refused while the CPU is hot (>= 80 °C) and, if the operator wants, while the ELS runs a program.
The H5 never depends on any of this: the lathe works with the Pi off.
"""
import json, os, platform, shutil, signal, subprocess, sys, threading, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OLLAMA_URL = "https://ollama.com/download/ollama-linux-arm64.tar.zst"
OLLAMA_PORT = 11434
HOT_C = 80.0
IDLE_UNLOAD_S = 300

LLM_MODELS = [
    {"id": "qwen2.5:1.5b", "label": "Qwen 2.5 1.5B", "note": "fast, good for short answers and tool calls", "sizeGb": 1.0, "minRamGb": 4},
    {"id": "llama3.2:1b", "label": "Llama 3.2 1B", "note": "smallest, basic answers", "sizeGb": 1.3, "minRamGb": 4},
    {"id": "qwen2.5:3b", "label": "Qwen 2.5 3B", "note": "better answers, slower; 8 GB Pi", "sizeGb": 1.9, "minRamGb": 8},
    {"id": "llama3.2:3b", "label": "Llama 3.2 3B", "note": "better answers, slower; 8 GB Pi", "sizeGb": 2.0, "minRamGb": 8},
]
STT_MODELS = [
    {"id": "tiny", "label": "Whisper tiny", "note": "fastest, short commands", "sizeGb": 0.08, "minRamGb": 2},
    {"id": "base", "label": "Whisper base", "note": "good balance, Polish and English", "sizeGb": 0.15, "minRamGb": 4},
    {"id": "small", "label": "Whisper small", "note": "most accurate, several seconds per sentence", "sizeGb": 0.5, "minRamGb": 8},
]
TTS_VOICES = [
    {"id": "en_US-lessac-medium", "label": "English (Lessac)", "sizeGb": 0.07, "minRamGb": 2},
    {"id": "en_GB-alan-medium", "label": "English UK (Alan)", "sizeGb": 0.07, "minRamGb": 2},
    {"id": "pl_PL-gosia-medium", "label": "Polski (Gosia)", "sizeGb": 0.07, "minRamGb": 2},
    {"id": "pl_PL-darkman-medium", "label": "Polski (Darkman)", "sizeGb": 0.07, "minRamGb": 2},
]
PIP_PACKAGES = {"stt": ["faster-whisper"], "tts": ["piper-tts"]}


# ---------------------------------------------------------------- system checks

def mem_gb():
    tot = avail = 0.0
    try:
        with open("/proc/meminfo") as f:
            for line in f:
                k, v = line.split(":", 1)
                if k == "MemTotal":
                    tot = int(v.split()[0]) / 1048576
                elif k == "MemAvailable":
                    avail = int(v.split()[0]) / 1048576
    except OSError:
        pass
    return round(tot, 1), round(avail, 1)


def cpu_temp():
    try:
        with open("/sys/class/thermal/thermal_zone0/temp") as f:
            return round(int(f.read()) / 1000, 1)
    except (OSError, ValueError):
        return None


def disk_free_gb(path):
    try:
        return round(shutil.disk_usage(path).free / 1e9, 1)
    except OSError:
        return 0.0


def supported():
    if sys.platform != "linux":
        return False, "local models run on the Raspberry Pi (Linux) only"
    if platform.machine() not in ("aarch64", "arm64"):
        return False, f"needs a 64-bit Raspberry Pi OS (this is {platform.machine()})"
    return True, ""


def low_priority_cmd(cmd, cores, mem_gb_max):
    """Run under a systemd user scope with CPU and memory limits when possible, always with nice 15."""
    base = ["nice", "-n", "15"] + cmd
    if shutil.which("systemd-run"):
        test = subprocess.run(["systemd-run", "--user", "--scope", "--quiet", "true"], capture_output=True, timeout=10)
        if test.returncode == 0:
            return ["systemd-run", "--user", "--scope", "--quiet", "-p", f"CPUQuota={cores * 100}%",
                    "-p", f"MemoryMax={int(mem_gb_max * 1024)}M"] + base
    return base


# ---------------------------------------------------------------- manager

class LocalAI:
    def __init__(self, store, base_dir=None):
        self.store = store
        self.dir = base_dir or os.path.expanduser("~/kw-ai")
        self.state_path = os.path.join(self.dir, "state.json")
        self.job = None          # {"component", "choice", "progress", "log", "error", "done"}
        self.cancel = threading.Event()
        self.procs = {}          # "llm" -> Popen, "stt" -> Popen (worker)
        self.lock = threading.Lock()
        self.stt_lock = threading.Lock()
        self.last_use = {}
        threading.Thread(target=self._reaper, daemon=True).start()

    # paths
    @property
    def venv_python(self):
        return os.path.join(self.dir, "venv", "bin", "python")

    @property
    def ollama_bin(self):
        return os.path.join(self.dir, "ollama", "bin", "ollama")

    def _state(self):
        try:
            with open(self.state_path) as f:
                return json.load(f)
        except (OSError, ValueError):
            return {"llm": None, "stt": None, "tts": None, "enabled": {"llm": False, "stt": False, "tts": False}, "onlyIdle": True}

    def _save_state(self, st):
        os.makedirs(self.dir, exist_ok=True)
        tmp = self.state_path + ".tmp"
        with open(tmp, "w") as f:
            json.dump(st, f, indent=1)
        os.replace(tmp, self.state_path)

    def status(self):
        ok, why = supported()
        tot, avail = mem_gb()
        st = self._state()
        return {
            "supported": ok, "why": why, "dir": self.dir,
            "ramGb": tot, "ramFreeGb": avail, "diskFreeGb": disk_free_gb(os.path.dirname(self.dir.rstrip("/")) or "/"),
            "tempC": cpu_temp(), "hot": (cpu_temp() or 0) >= HOT_C,
            "installed": {"llm": st.get("llm"), "stt": st.get("stt"), "tts": st.get("tts")},
            "enabled": st.get("enabled", {}), "onlyIdle": st.get("onlyIdle", True),
            "running": {k: p.poll() is None for k, p in self.procs.items()},
            "job": self.job,
            "catalog": {"llm": LLM_MODELS, "stt": STT_MODELS, "tts": TTS_VOICES},
        }

    # ------------------------------------------------------------ install / remove
    def install(self, component, choice):
        ok, why = supported()
        if not ok:
            raise ValueError(why)
        cat = {"llm": LLM_MODELS, "stt": STT_MODELS, "tts": TTS_VOICES}.get(component)
        item = next((m for m in cat or [] if m["id"] == choice), None)
        if not item:
            raise ValueError("unknown component or model")
        tot, _ = mem_gb()
        if tot and tot + 0.3 < item["minRamGb"]:
            raise ValueError(f"{item['label']} needs a Pi with {item['minRamGb']} GB RAM (this one has {tot} GB)")
        need = item["sizeGb"] + (0.6 if component == "llm" else 0.5) + 1.0
        if disk_free_gb(os.path.dirname(self.dir.rstrip("/")) or "/") < need:
            raise ValueError(f"not enough space on the SD card: needs about {need:.1f} GB free")
        with self.lock:
            if self.job and not self.job.get("done"):
                raise ValueError("another download is running")
            self.cancel.clear()
            self.job = {"component": component, "choice": choice, "progress": 0.0, "log": "starting", "error": None, "done": False}
        threading.Thread(target=self._install, args=(component, choice), daemon=True).start()
        return self.job

    def cancel_job(self):
        self.cancel.set()
        return {"ok": True}

    def _step(self, text, progress=None):
        self.job["log"] = text
        if progress is not None:
            self.job["progress"] = round(progress, 3)
        if self.cancel.is_set():
            raise InterruptedError("cancelled")

    def _install(self, component, choice):
        try:
            os.makedirs(self.dir, exist_ok=True)
            if component == "llm":
                self._install_ollama()
                self._pull_model(choice)
            else:
                self._ensure_venv(component)
                if component == "stt":
                    self._step(f"downloading Whisper {choice}", 0.8)
                    self._worker_call({"op": "load_stt", "model": choice, "dir": os.path.join(self.dir, "whisper")}, timeout=1800)
                else:
                    self._download_voice(choice)
            st = self._state()
            st[component] = choice
            self._save_state(st)
            self._step("ready", 1.0)
        except InterruptedError:
            self.job["error"] = "cancelled"
        except Exception as e:  # shown in the app
            self.job["error"] = str(e)[:400]
        finally:
            self.job["done"] = True

    def _download(self, url, dst, p0, p1):
        req = urllib.request.Request(url, headers={"User-Agent": "kw-els-pi"})
        with urllib.request.urlopen(req, timeout=60) as r, open(dst + ".part", "wb") as f:
            total = int(r.headers.get("Content-Length") or 0)
            got = 0
            while True:
                chunk = r.read(1 << 16)
                if not chunk:
                    break
                f.write(chunk)
                got += len(chunk)
                self._step(f"downloading {os.path.basename(dst)} {got / 1e6:.0f} MB", p0 + (p1 - p0) * (got / total if total else 0))
        os.replace(dst + ".part", dst)

    def _install_ollama(self):
        if os.path.exists(self.ollama_bin):
            return
        if not shutil.which("zstd"):
            raise RuntimeError("the Ollama archive needs zstd: sudo apt install zstd")
        arc = os.path.join(self.dir, "ollama-linux-arm64.tar.zst")
        self._download(OLLAMA_URL, arc, 0.0, 0.4)
        self._step("unpacking Ollama", 0.42)
        dst = os.path.join(self.dir, "ollama")
        os.makedirs(dst, exist_ok=True)
        subprocess.run(["tar", "--zstd", "-xf", arc, "-C", dst], check=True)
        os.remove(arc)

    def _ollama_env(self):
        env = dict(os.environ)
        env.update({"OLLAMA_HOST": f"127.0.0.1:{OLLAMA_PORT}", "OLLAMA_MODELS": os.path.join(self.dir, "models"),
                    "OLLAMA_KEEP_ALIVE": "5m", "OLLAMA_MAX_LOADED_MODELS": "1", "OLLAMA_NUM_PARALLEL": "1",
                    "LD_LIBRARY_PATH": os.path.join(self.dir, "ollama", "lib") + ":" + env.get("LD_LIBRARY_PATH", "")})
        return env

    def _start_ollama(self):
        p = self.procs.get("llm")
        if p and p.poll() is None:
            return
        tot, _ = mem_gb()
        cmd = low_priority_cmd([self.ollama_bin, "serve"], cores=3, mem_gb_max=max(1.5, tot - 1.5))
        self.procs["llm"] = subprocess.Popen(cmd, env=self._ollama_env(), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                             start_new_session=True)
        for _ in range(40):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{OLLAMA_PORT}/api/version", timeout=1).read()
                return
            except OSError:
                time.sleep(0.5)
        raise RuntimeError("Ollama did not start")

    def _pull_model(self, model):
        self._start_ollama()
        req = urllib.request.Request(f"http://127.0.0.1:{OLLAMA_PORT}/api/pull", data=json.dumps({"model": model, "stream": True}).encode(),
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=3600) as r:
            for line in r:
                ev = json.loads(line or b"{}")
                if ev.get("error"):
                    raise RuntimeError(ev["error"])
                tot, done = ev.get("total"), ev.get("completed")
                self._step(f"model: {ev.get('status', '')}", 0.45 + 0.55 * (done / tot) if tot and done else None)
        if not self._state().get("enabled", {}).get("llm"):
            self._stop("llm")

    def _ensure_venv(self, component):
        if not os.path.exists(self.venv_python):
            self._step("creating Python environment", 0.05)
            subprocess.run([sys.executable, "-m", "venv", os.path.join(self.dir, "venv")], check=True)
        self._step(f"installing {' '.join(PIP_PACKAGES[component])} (a few minutes)", 0.1)
        p = subprocess.Popen(["nice", "-n", "15", self.venv_python, "-m", "pip", "install", "--progress-bar", "off", "-q"] + PIP_PACKAGES[component],
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        out = []
        for line in p.stdout:
            out.append(line.strip())
            self._step("pip: " + line.strip()[:120], None)
        if p.wait() != 0:
            raise RuntimeError("pip failed: " + " ".join(out[-3:]))
        self._step("packages installed", 0.6)

    def _piper_module(self):
        for mod in ("piper_tts", "piper"):
            if subprocess.run([self.venv_python, "-c", f"import {mod}.download_voices"], capture_output=True).returncode == 0:
                return mod
        raise RuntimeError("Piper is not installed")

    def _download_voice(self, voice):
        self._step(f"downloading voice {voice}", 0.7)
        vdir = os.path.join(self.dir, "voices")
        os.makedirs(vdir, exist_ok=True)
        subprocess.run([self.venv_python, "-m", f"{self._piper_module()}.download_voices", voice, "--data-dir", vdir],
                       check=True, capture_output=True, timeout=900)

    def remove(self, component):
        self._stop(component)
        st = self._state()
        if component == "llm" and st.get("llm"):
            shutil.rmtree(os.path.join(self.dir, "models"), ignore_errors=True)
            shutil.rmtree(os.path.join(self.dir, "ollama"), ignore_errors=True)
        elif component == "stt":
            shutil.rmtree(os.path.join(self.dir, "whisper"), ignore_errors=True)
        elif component == "tts":
            shutil.rmtree(os.path.join(self.dir, "voices"), ignore_errors=True)
        st[component] = None
        st.setdefault("enabled", {})[component] = False
        if not st.get("stt") and not st.get("tts"):
            shutil.rmtree(os.path.join(self.dir, "venv"), ignore_errors=True)
        self._save_state(st)
        return self.status()

    # ------------------------------------------------------------ on / off and guards
    def enable(self, component, on, only_idle=None):
        st = self._state()
        if on and not st.get(component):
            raise ValueError("download it first")
        st.setdefault("enabled", {})[component] = bool(on)
        if only_idle is not None:
            st["onlyIdle"] = bool(only_idle)
        self._save_state(st)
        if not on:
            self._stop(component)
        return self.status()

    def guard(self, component, els_busy=False):
        st = self._state()
        if not st.get(component) or not st.get("enabled", {}).get(component):
            raise ValueError(f"local {component.upper()} is off (Machine > Local AI)")
        if (cpu_temp() or 0) >= HOT_C:
            raise ValueError("the Pi is hot (>= 80 °C): local AI paused, check the cooler")
        if els_busy and st.get("onlyIdle", True):
            raise ValueError("local AI waits while the ELS runs a program (Settings, Assistant to change)")
        _, avail = mem_gb()
        if component == "llm" and "llm" not in self.procs:
            need = next((m["sizeGb"] for m in LLM_MODELS if m["id"] == st["llm"]), 1.0) + 0.5
            if avail and avail < need:
                raise ValueError(f"not enough free memory for the model ({avail} GB free, needs {need:.1f} GB)")
        self.last_use[component] = time.time()
        return st[component]

    def _stop(self, component):
        p = self.procs.pop(component, None)
        if p and p.poll() is None:
            try:
                os.killpg(p.pid, signal.SIGTERM)
                p.wait(timeout=10)
            except (OSError, subprocess.TimeoutExpired):
                p.kill()

    def _reaper(self):
        while True:
            time.sleep(30)
            for comp in list(self.procs):
                if time.time() - self.last_use.get(comp, 0) > IDLE_UNLOAD_S:
                    self._stop(comp)  # frees the memory; started again on the next request

    # ------------------------------------------------------------ LLM (Ollama chat API)
    def llm_url(self, els_busy=False):
        model = self.guard("llm", els_busy)
        self._start_ollama()
        return f"http://127.0.0.1:{OLLAMA_PORT}/api/chat", model

    # ------------------------------------------------------------ speech
    def _worker(self):
        p = self.procs.get("stt")
        if p and p.poll() is None:
            return p
        cmd = low_priority_cmd([self.venv_python, os.path.join(HERE, "localai_worker.py")], cores=2, mem_gb_max=2.0)
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, start_new_session=True)
        self.procs["stt"] = p
        return p

    def _worker_call(self, req, timeout=120):
        with self.stt_lock:
            p = self._worker()
            p.stdin.write(json.dumps(req) + "\n")
            p.stdin.flush()
            result = {}
            t = threading.Thread(target=lambda: result.update(json.loads(p.stdout.readline() or '{"error":"worker stopped"}')))
            t.start()
            t.join(timeout)
            if t.is_alive():
                self._stop("stt")
                raise RuntimeError("speech recognition took too long")
            if result.get("error"):
                raise RuntimeError(result["error"])
            return result

    def stt(self, audio_bytes, lang=None, els_busy=False):
        model = self.guard("stt", els_busy)
        os.makedirs(os.path.join(self.dir, "tmp"), exist_ok=True)
        fp = os.path.join(self.dir, "tmp", f"in-{time.time_ns()}.webm")
        with open(fp, "wb") as f:
            f.write(audio_bytes)
        try:
            return self._worker_call({"op": "stt", "model": model, "dir": os.path.join(self.dir, "whisper"), "path": fp,
                                      "lang": lang if lang in ("pl", "en") else None})
        finally:
            os.remove(fp)

    def tts(self, text, els_busy=False):
        voice = self.guard("tts", els_busy)  # the downloaded voice
        out = os.path.join(self.dir, "tmp", f"out-{time.time_ns()}.wav")
        os.makedirs(os.path.dirname(out), exist_ok=True)
        cmd = ["nice", "-n", "15", self.venv_python, "-m", self._piper_module(), "-m", voice, "--data-dir",
               os.path.join(self.dir, "voices"), "-f", out, "--", text[:1200]]
        subprocess.run(cmd, check=True, capture_output=True, timeout=60)
        try:
            with open(out, "rb") as f:
                return f.read()
        finally:
            os.remove(out)
