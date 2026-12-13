"""Integration harness: disposable homes, real term-llm, local synthetic LLM only."""

import contextlib, json, os, pathlib, shutil, socket, subprocess, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import urlopen, Request

Path = pathlib.Path
ROOT = Path(__file__).resolve().parents[1]
BINARY = shutil.which("term-llm")


class Model(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(
            b'{"object":"list","data":[{"id":"fixture","object":"model"}]}'
        )

    def do_POST(self):
        payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if "chat/completions" not in self.path:
            self.send_error(404)
            return
        prompt = " ".join(
            str(m["content"])
            for m in payload["messages"]
            if m["role"] in ("developer", "system")
        )
        identity = " ".join(
            tag
            for tag in (
                "VOICE-one",
                "VOICE-two",
                "VOICE-three",
                "VOICE-edited",
                "VOICE-four",
            )
            if tag in prompt
        )
        answer = "Answer: " + identity
        if "You generate concise, specific titles" in prompt:
            latest = "last train" in str(payload["messages"])
            answer = json.dumps({
                "short_title": "Evening train times" if latest else "Museum opening hours",
                "long_title": "Catch the last train home" if latest else "Check the museum's opening hours",
                "confidence": 0.95,
            })
        body = {
            "id": "test",
            "created": 1,
            "model": "fixture",
            "object": "chat.completion.chunk",
        }
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for delta, end in [
            ({"role": "assistant", "content": answer}, None),
            ({}, "stop"),
        ]:
            chunk = {
                **body,
                "choices": [{"index": 0, "delta": delta, "finish_reason": end}],
            }
            self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
        self.wfile.write(b"data: [DONE]\n\n")


def http(url, payload=None):
    data = None if payload is None else json.dumps(payload).encode()
    with urlopen(
        Request(url, data=data, headers={"content-type": "application/json"}), timeout=4
    ) as r:
        return json.load(r)


@contextlib.contextmanager
def fixture(home, model_port, projects=False, titles=False):
    home = Path(home)
    cwd = home / "project"
    cwd.mkdir()
    cfg = home / "config/term-llm"
    ext = cfg / "extensions/term-agents"
    ext.mkdir(parents=True)
    env = {
        "PATH": os.environ["PATH"],
        "HOME": str(home),
        "XDG_CONFIG_HOME": str(home / "config"),
        "XDG_DATA_HOME": str(home / "data"),
        "XDG_CACHE_HOME": str(home / "cache"),
        "TERM_LLM_SKIP_UPDATE_CHECK": "1",
        "LANG": "C.UTF-8",
        "TERM": "xterm-256color",
    }
    (cfg / "config.yaml").write_text(f"""default_provider: example
providers:
  example:
    type: openai_compatible
    base_url: http://127.0.0.1:{model_port}/v1
    model: fixture
    fast_model: fixture
serve:
  auto_title: {"true" if titles else "false"}
""")
    for name in ["one", "two", "three", "four", "five", "six"]:
        agent = cfg / "agents" / name
        agent.mkdir(parents=True)
        (agent / "agent.yaml").write_text(
            f"name: {name}\ndescription: Testing {name}\nskills: none\ntools:\n  enabled: [glob]\n"
        )
        (agent / "system.md").write_text("VOICE-" + name)
    for src in [*ROOT.glob("*.js"), ROOT / "style.css", ROOT / "extension.yaml"]:
        shutil.copyfile(src, ext / src.name)
    shutil.copytree(ROOT / "database", ext / "database")
    # A test-only bridge lets us check workspace/watch state without shipping test hooks.
    bridge = ext.parent / "test-bridge"
    bridge.mkdir()
    (bridge / "extension.yaml").write_text(
        "title: Fixture\nformat_version: 1\njs: main.js\n"
    )
    (bridge / "main.js").write_text("export function activate(ui){window.testHost=ui;}")
    (ext.parent / "extensions.yaml").write_text("enabled: [test-bridge, term-agents]\n")
    # Approval is directory- and digest-specific. Only approve this checkout in the temporary test HOME.
    proc = subprocess.run(
        ["script", "-qec", "term-llm extensions approve-db term-agents", "/dev/null"],
        input="y\n",
        text=True,
        capture_output=True,
        cwd=cwd,
        env=env,
        timeout=12,
    )
    assert "Approved the current" in proc.stdout, (proc.stdout[-500:], proc.stderr)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    base = f"http://127.0.0.1:{port}/sample/"
    out = home / "output.log"
    with out.open("w") as report:
        p = subprocess.Popen(
            [
                BINARY,
                "serve",
                "web",
                "jobs",
                "--host",
                "127.0.0.1",
                "--auth",
                "none",
                "--port",
                str(port),
                "--base-path",
                "/sample",
                "--projects" if projects else "--no-projects",
                "--default-agent",
                "one",
            ],
            env=env,
            cwd=cwd,
            stdout=report,
            stderr=report,
        )
        try:
            for _ in range(100):
                try:
                    if http(base + "healthz")["status"] == "ok":
                        break
                except OSError:
                    pass
                if p.poll() is not None:
                    raise RuntimeError("host stopped")
                time.sleep(0.1)
            else:
                raise RuntimeError("host unavailable")
            http(
                base + "v2/jobs",
                {
                    "name": "Daily digest",
                    "enabled": False,
                    "runner_type": "program",
                    "runner_config": {"command": "/bin/true"},
                    "trigger_type": "manual",
                    "trigger_config": {},
                    "timeout_seconds": 20,
                },
            )
            yield base
        except Exception:
            print(out.read_text()[-1200:])
            raise
        finally:
            p.terminate()
            p.wait(timeout=18)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Model) as model:
        threading.Thread(target=model.serve_forever, daemon=True).start()
        for mode in os.getenv("MODES", "personal projects titles").split():
            with (
                tempfile.TemporaryDirectory() as home,
                fixture(home, model.server_port, mode == "projects", mode == "titles") as base,
            ):
                subprocess.run(
                    ["node", str(ROOT / "tests/browser.mts"), base, mode],
                    check=True,
                    timeout=180,
                )
