#!/usr/bin/env python3
"""Lumenfall dev tool: one command for every check, for people and agents alike.

    python tools/lf.py compile          # compile scripts, list errors
    python tools/lf.py test             # EditMode tests
    python tools/lf.py scene            # Lumenfall > Build Prototype Scene
    python tools/lf.py player           # Windows build to Builds/Windows/Lumenfall.exe
    python tools/lf.py smoke            # headless host (-smoketest) + client, checks the run loop
    python tools/lf.py shot             # screenshot of a windowed host (never steals focus)
    python tools/lf.py check            # compile + test + scene (+ player + smoke with --full)
    python tools/lf.py package          # playtest archive to send to friends (Builds/Lumenfall-playtest.tar.xz)
    python tools/lf.py mcp <tool> [json]  # call any MCP for Unity tool on the open editor
    python tools/lf.py worktree add <name> # separate checkout for a parallel agent (outside OneDrive)
    python tools/lf.py clean-generated     # reset generated scene/prefabs before committing on an agent branch

If the Unity editor has THIS project open, commands go through MCP for Unity (http://127.0.0.1:8080/mcp)
so nobody has to close it. Otherwise Unity runs headless (-batchmode). Exit code 0 means pass.
Standard library only.
"""
import argparse
import json
import os
import random
import re
import socket
import subprocess
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILDS = os.path.join(ROOT, "Builds")
LOGS = os.path.join(BUILDS, "logs")
RESULTS = os.path.join(BUILDS, "automation")
PLAYER = os.path.join(BUILDS, "Windows", "Lumenfall.exe")
MCP_URL = os.environ.get("UNITY_MCP_URL", "http://127.0.0.1:8080/mcp")


def log(msg):
    print(msg, flush=True)


# --------------------------------------------------------------------------- Unity editor


def unity_exe():
    if os.environ.get("UNITY_EXE"):
        return os.environ["UNITY_EXE"]
    with open(os.path.join(ROOT, "ProjectSettings", "ProjectVersion.txt"), encoding="utf-8") as f:
        version = re.search(r"m_EditorVersion:\s*(\S+)", f.read()).group(1)
    path = rf"C:\Program Files\Unity\Hub\Editor\{version}\Editor\Unity.exe"
    if not os.path.exists(path):
        sys.exit(f"Unity {version} not found at {path}; set UNITY_EXE")
    return path


def _norm(path):
    return os.path.normcase(os.path.normpath(path.strip().strip('"')))


def editor_open():
    """True if an interactive (non-batch) Unity editor has this project open."""
    try:
        out = subprocess.run(
            ["powershell", "-NoProfile", "-Command",
             "Get-CimInstance Win32_Process -Filter \"Name='Unity.exe'\" | ForEach-Object { $_.CommandLine }"],
            capture_output=True, text=True, timeout=30).stdout
    except (OSError, subprocess.TimeoutExpired):
        return False
    for line in out.splitlines():
        if "-batchmode" in line.lower():
            continue
        m = re.search(r'-projectpath\s+("([^"]+)"|(\S+))', line, re.IGNORECASE)
        if m and _norm(m.group(2) or m.group(3)) == _norm(ROOT):
            return True
    return False


def batch(args, name, timeout=1800):
    """Runs Unity headless on this project; returns (exit code, log text)."""
    os.makedirs(LOGS, exist_ok=True)
    log_path = os.path.join(LOGS, f"unity-{name}.log")
    cmd = [unity_exe(), "-batchmode", "-nographics", "-projectPath", ROOT, "-logFile", log_path] + args
    log(f"[lf] Unity (headless): {name} ...")
    try:
        code = subprocess.run(cmd, timeout=timeout).returncode
    except subprocess.TimeoutExpired:
        code = 124
    text = open(log_path, encoding="utf-8", errors="replace").read() if os.path.exists(log_path) else ""
    return code, text


def compile_errors(text):
    return sorted(set(re.findall(r"^.*error CS\d+.*$", text, re.MULTILINE)))


# --------------------------------------------------------------------------- MCP for Unity


class Mcp:
    """Minimal MCP (streamable HTTP) client for MCP for Unity."""

    def __init__(self, url=MCP_URL):
        self.url = url
        self.session = None
        self._id = 0
        result, headers = self._post({"method": "initialize", "params": {
            "protocolVersion": "2025-03-26", "capabilities": {},
            "clientInfo": {"name": "lumenfall-lf", "version": "1"}}}, want_headers=True)
        self.session = headers.get("mcp-session-id")
        self._post({"method": "notifications/initialized"}, notification=True)

    def _post(self, body, notification=False, want_headers=False, timeout=600):
        body = dict(body, jsonrpc="2.0")
        if not notification:
            self._id += 1
            body["id"] = self._id
        req = urllib.request.Request(self.url, data=json.dumps(body).encode(), method="POST", headers={
            "Content-Type": "application/json", "Accept": "application/json, text/event-stream",
            **({"Mcp-Session-Id": self.session} if self.session else {})})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            headers = {k.lower(): v for k, v in resp.headers.items()}
            raw = resp.read().decode("utf-8", errors="replace")
        if notification:
            return None
        payload = None
        for line in raw.splitlines():
            if line.startswith("data:"):
                payload = json.loads(line[5:].strip())
        if payload is None and raw.strip().startswith("{"):
            payload = json.loads(raw)
        if payload is None:
            raise RuntimeError(f"No MCP response: {raw[:300]}")
        if "error" in payload:
            raise RuntimeError(f"MCP error: {payload['error']}")
        return (payload["result"], headers) if want_headers else payload["result"]

    def call(self, tool, args=None, timeout=600):
        result = self._post({"method": "tools/call", "params": {"name": tool, "arguments": args or {}}}, timeout=timeout)
        if result.get("structuredContent") is not None:
            data = result["structuredContent"]
        else:
            text = "".join(c.get("text", "") for c in result.get("content", []))
            try:
                data = json.loads(text)
            except ValueError:
                data = {"text": text}
        if result.get("isError"):
            raise RuntimeError(f"{tool} failed: {json.dumps(data)[:500]}")
        return data


def mcp():
    try:
        return Mcp()
    except OSError as e:
        sys.exit(f"[lf] Unity is open but MCP for Unity isn't answering at {MCP_URL} ({e}). "
                 "Check Window > MCP for Unity, or close Unity to use headless mode.")


def wait_result(name, started, timeout):
    """Waits for Builds/automation/<name>.json written after `started` (see Automation.cs)."""
    path = os.path.join(RESULTS, name + ".json")
    deadline = time.time() + timeout
    while time.time() < deadline:
        if os.path.exists(path) and os.path.getmtime(path) >= started - 1:
            try:
                return json.load(open(path, encoding="utf-8"))
            except ValueError:
                pass  # being written
        time.sleep(2)
    return {"ok": False, "message": f"timed out after {timeout}s waiting for {path}"}


def run_menu_job(name, menu, timeout):
    started = time.time()
    m = mcp()
    m.call("refresh_unity", {"mode": "if_dirty", "scope": "all", "compile": "request", "wait_for_ready": True})
    try:
        m.call("execute_menu_item", {"menu_path": menu}, timeout=30)
    except Exception as e:  # long jobs block the editor; the result file is the source of truth
        log(f"[lf] (menu call returned early: {str(e)[:120]}) waiting for result file...")
    return wait_result(name, started, timeout)


# --------------------------------------------------------------------------- commands


def cmd_compile(_):
    if editor_open():
        m = mcp()
        m.call("read_console", {"action": "clear"})
        m.call("refresh_unity", {"mode": "force", "scope": "all", "compile": "request", "wait_for_ready": True})
        data = m.call("read_console", {"action": "get", "types": ["error"], "count": "200", "format": "plain"})
        lines = [str(x) for x in (data.get("data") or [])]
        errors = sorted({l for l in lines if "error CS" in l})
        other = [l for l in lines if "error CS" not in l]
        for l in other[:10]:
            log(f"[console error] {l[:300]}")
    else:
        code, text = batch(["-quit"], "compile")
        errors = compile_errors(text)
        if code != 0 and not errors:
            errors = [f"Unity exited with code {code}; see {os.path.join(LOGS, 'unity-compile.log')}"]
    for e in errors:
        log(e)
    log(f"[lf] compile: {'FAILED, ' + str(len(errors)) + ' error(s)' if errors else 'OK'}")
    return 1 if errors else 0


def _summarize_mcp_tests(data):
    text = json.dumps(data)
    def num(key):
        m = re.search(rf'"{key}"\s*:\s*(\d+)', text)
        return int(m.group(1)) if m else None
    return num("total"), num("passed"), num("failed")


def cmd_test(args):
    if editor_open():
        m = mcp()
        m.call("refresh_unity", {"mode": "if_dirty", "scope": "all", "compile": "request", "wait_for_ready": True})
        job = m.call("run_tests", {"mode": args.mode})
        job_id = json.dumps(job)
        job_id = re.search(r'"job_id"\s*:\s*"([^"]+)"', job_id).group(1)
        deadline = time.time() + 900
        while True:
            data = m.call("get_test_job", {"job_id": job_id, "include_failed_tests": True, "wait_timeout": 60})
            status = re.search(r'"status"\s*:\s*"([^"]+)"', json.dumps(data))
            if status and status.group(1).lower() in ("succeeded", "failed", "completed", "complete", "done", "error", "cancelled"):
                break
            if time.time() > deadline:
                log("[lf] test: timed out")
                return 1
        total, passed, failed = _summarize_mcp_tests(data)
        if failed:
            log(json.dumps(data, indent=1)[:4000])
        ok = failed == 0 and (total or 0) > 0
        log(f"[lf] test ({args.mode}): {'OK' if ok else 'FAILED'} - {passed}/{total} passed, {failed} failed")
        return 0 if ok else 1

    os.makedirs(LOGS, exist_ok=True)
    xml_path = os.path.join(LOGS, f"tests-{args.mode}.xml")
    if os.path.exists(xml_path):
        os.remove(xml_path)
    code, text = batch(["-runTests", "-testPlatform", args.mode, "-testResults", xml_path], f"test-{args.mode}")
    errors = compile_errors(text)
    if errors or not os.path.exists(xml_path):
        for e in errors:
            log(e)
        log(f"[lf] test: FAILED - no results (Unity exit {code}); see {os.path.join(LOGS, f'unity-test-{args.mode}.log')}")
        return 1
    run = ET.parse(xml_path).getroot()
    total, passed, failed = (int(run.get(k, 0)) for k in ("total", "passed", "failed"))
    for case in run.iter("test-case"):
        if case.get("result") == "Failed":
            msg = case.find(".//message")
            log(f"FAILED {case.get('fullname')}: {(msg.text or '').strip()[:300] if msg is not None else ''}")
    ok = failed == 0 and total > 0
    log(f"[lf] test ({args.mode}): {'OK' if ok else 'FAILED'} - {passed}/{total} passed, {failed} failed")
    return 0 if ok else 1


def _job(name, method, menu, timeout):
    if editor_open():
        result = run_menu_job(name, menu, timeout)
    else:
        started = time.time()
        code, text = batch(["-executeMethod", method], name, timeout)
        for e in compile_errors(text):
            log(e)
        result = wait_result(name, started, 5)
        if code != 0 and result.get("ok"):
            result = {"ok": False, "message": f"Unity exited with code {code}"}
    log(f"[lf] {name}: {'OK' if result.get('ok') else 'FAILED'} - {result.get('message')}")
    return 0 if result.get("ok") else 1


def cmd_scene(_):
    return _job("scene", "Lumenfall.EditorTools.Automation.BuildScene",
                "Lumenfall/Automation/Build Prototype Scene (no prompts)", 600)


def cmd_player(_):
    return _job("player", "Lumenfall.EditorTools.Automation.BuildWindowsPlayer",
                "Lumenfall/Automation/Build Windows Player", 1800)


def free_port():
    for _ in range(50):
        port = random.randint(20000, 40000)
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    return 7777


def ensure_player(args):
    if getattr(args, "build", False) or not os.path.exists(PLAYER):
        if cmd_player(args) != 0:
            sys.exit(1)


BAD_LINE = re.compile(r"Exception|NullReference|\bError\b|\[Error\]|Can't spawn|missing a prefab", re.IGNORECASE)


def cmd_smoke(args):
    """Headless host with -smoketest plus a headless client; passes if the loop runs with no errors."""
    ensure_player(args)
    os.makedirs(LOGS, exist_ok=True)
    port = str(free_port())
    host_log, client_log = os.path.join(LOGS, "smoke-host.log"), os.path.join(LOGS, "smoke-client.log")
    common = ["-batchmode", "-nographics", "-port", port]
    if args.online:
        # Through Unity Relay with a join code, as two separate anonymous players.
        log(f"[lf] smoke: ONLINE (Unity Relay) host + client for {args.seconds}s ...")
        host = subprocess.Popen([PLAYER] + common + ["-hostonline", "-profile", "smokehost", "-smoketest", "-name", "Smoke Host", "-logFile", host_log])
        code = None
        deadline = time.time() + 45
        while time.time() < deadline and code is None and host.poll() is None:
            time.sleep(1)
            if os.path.exists(host_log):
                m = re.search(r"\[Relay\] Hosting online\. Join code: (\S+)",
                              open(host_log, encoding="utf-8", errors="replace").read())
                code = m.group(1) if m else None
        if code is None:
            host.kill()
            text = open(host_log, encoding="utf-8", errors="replace").read() if os.path.exists(host_log) else ""
            for line in text.splitlines():
                if "[Relay]" in line or "Exception" in line:
                    log("  " + line[:300])
            log("[lf] smoke: FAILED - the host never got a Relay join code (see above)")
            return 1
        log(f"[lf] smoke: join code {code}")
        client = subprocess.Popen([PLAYER] + common + ["-joincode", code, "-profile", "smokeclient", "-smoketest", "-logFile", client_log])
    else:
        log(f"[lf] smoke: host + client on port {port} for {args.seconds}s ...")
        host = subprocess.Popen([PLAYER] + common + ["-host", "-smoketest", "-name", "Smoke Host", "-logFile", host_log])
        time.sleep(6)
        client = subprocess.Popen([PLAYER] + common + ["-join", "127.0.0.1", "-smoketest", "-logFile", client_log])
    try:
        time.sleep(args.seconds)
    finally:
        for p in (host, client):
            p.kill()
        time.sleep(1)

    host_text = open(host_log, encoding="utf-8", errors="replace").read()
    client_text = open(client_log, encoding="utf-8", errors="replace").read()
    for line in host_text.splitlines():
        if line.startswith(("[Run]", "[Smoke]", "[Upgrades]")):
            log("  " + line)
    for line in client_text.splitlines():
        if line.startswith("[Smoke] [client]") or line.startswith("[Relay]"):
            log("  " + line)
    problems = [f"host: {l}" for l in host_text.splitlines() if BAD_LINE.search(l)]
    problems += [f"client: {l}" for l in client_text.splitlines() if BAD_LINE.search(l)]
    expect = ["[Smoke] Claim: True", "[Run] Night 1: Dusk"]
    if args.seconds >= 110:
        expect.append("[Run] Night 1: Night")
    if args.seconds >= 130:  # the smoke test cuts night 1 short, then drafts an upgrade at dawn
        expect.append("[Smoke] Upgrade picked:")
        if "NOT APPLIED" in host_text:
            problems.append("host upgrade pick did not change its stat")
    if args.seconds >= 155:  # the client never picks: the dawn timeout must auto-pick for it
        expect.append("auto-picked")
    # The Hearth cart: relighting its next beacon sends it rolling; it arrives; a driver gallops faster than it walks.
    expect += ["[Run] Hearth rolling to", "[Run] Hearth arrived at", "[Run] Smoke Host took the reins"]
    problems += [f"missing expected log line: {e}" for e in expect if e not in host_text]
    m = re.search(r"\[Smoke\] Driver: mounted True, .*walk ([\d.]+) m/s, gallop ([\d.]+) m/s, on seat yes, searchlight True, .*jumped down True", host_text)
    if not m:
        problems.append("driver test failed: not mounted, not on the seat, no searchlight, or did not jump down")
    elif float(m.group(2)) < float(m.group(1)) * 1.4:
        problems.append(f"galloping ({m.group(2)} m/s) is not faster than walking ({m.group(1)} m/s)")
    if not re.search(r"\[client\] hearth road ([1-9]\d*)m", client_text):
        problems.append("client never saw the Hearth cart move along its road")
    # Rivet Scattergun fired through the server path: pellets landed and shoved the target; the client saw the swap.
    if not re.search(r"\[Smoke\] Scattergun: \d+ pellets, [1-9]\d* hits, .*knockback applied yes", host_text):
        problems.append("scattergun smoke shot missing, missed, or applied no knockback")
    # Co-op HUD: the client sees the host's chosen name (replicated from the host's -name).
    if "[Smoke] [client] teammates: Smoke Host" not in client_text:
        problems.append("client HUD did not see the host as teammate 'Smoke Host' (player names not replicated?)")
    if "host weapon changed to Rivet Scattergun" not in client_text:
        problems.append("client never saw the host switch to the Rivet Scattergun")
    # The client must see the right objects (catches broken network prefab ids).
    if "CLIENT OK" not in client_text:
        problems.append("client did not report CLIENT OK (wrong or missing networked objects on the client)")
    if re.search(r"\[client\].*\(([1-9]\d*) without a definition\)", client_text):
        problems.append("client has enemies without a definition (spawned the wrong prefab?)")
    if "player(s)" in host_text and "for 2 player(s)" not in host_text:
        problems.append("client never joined (night spawned for fewer than 2 players)")
    for p in problems[:30]:
        log("  PROBLEM " + p[:300])
    log(f"[lf] smoke: {'FAILED' if problems else 'OK'} (logs: {host_log}, {client_log})")
    return 1 if problems else 0


def cmd_shot(args):
    """Windowed host, screenshot after N seconds. Uses PrintWindow, so it never takes focus."""
    ensure_player(args)
    out = args.out or os.path.join(BUILDS, "screenshots", time.strftime("shot-%Y%m%d-%H%M%S.png"))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    extra = ["-smoketest"] if args.smoketest else []
    port = str(free_port())
    proc = subprocess.Popen([PLAYER, "-screen-fullscreen", "0", "-screen-width", "1280", "-screen-height", "720",
                             "-port", port, "-host", "-name", "Host", "-logFile", os.path.join(LOGS, "shot.log")] + extra)
    mates = []
    if args.coop:
        # Headless teammates join so the co-op HUD has someone to show.
        time.sleep(6)
        for i in range(args.coop):
            mates.append(subprocess.Popen([PLAYER, "-batchmode", "-nographics", "-port", port, "-join", "127.0.0.1",
                                           "-name", f"Teammate {i + 2}", "-logFile", os.path.join(LOGS, f"shot-mate{i + 2}.log")]))
    try:
        time.sleep(args.seconds)
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                        os.path.join(ROOT, "tools", "capture-window.ps1"), "-ProcessId", str(proc.pid), "-Out", out],
                       check=True, capture_output=True)
    finally:
        proc.kill()
        for m in mates:
            m.kill()
    log(f"[lf] shot: {out}")
    return 0


def cmd_package(args):
    """Builds the player and packs it as Builds/Lumenfall-playtest.tar.xz (max LZMA: ~27 MB, small enough to
    send in chat). Windows 11 opens it with Extract All; 7-Zip on Windows 10."""
    import lzma
    import tarfile
    ensure_player(args)
    out = os.path.join(BUILDS, "Lumenfall-playtest.tar.xz")
    keep = lambda ti: None if "DontShip" in ti.name else ti  # Unity's debug folder, not for players
    with tarfile.open(out, "w:xz", preset=9 | lzma.PRESET_EXTREME) as t:
        t.add(os.path.dirname(PLAYER), arcname="Lumenfall", filter=keep)
    log(f"[lf] package: {out} ({os.path.getsize(out) / 1048576:.1f} MB)")
    return 0


def cmd_check(args):
    steps = [("compile", cmd_compile), ("test", cmd_test), ("scene", cmd_scene)]
    if args.full:
        args.build = True
        steps += [("smoke", cmd_smoke)]
    for name, fn in steps:
        if fn(args) != 0:
            log(f"[lf] check: FAILED at {name}")
            return 1
    log("[lf] check: OK")
    return 0


# Files the scene builder (or Unity itself) rewrites on every build. Agent branches don't commit them, so
# parallel branches never conflict on churn; the lead regenerates and commits them once after merging.
GENERATED = [
    "Assets/_Lumenfall/Scenes", "Assets/_Lumenfall/Prefabs", "Assets/_Lumenfall/Materials",
    "Assets/_Lumenfall/Settings", "Assets/_Lumenfall/Art/Fx", "Assets/DefaultNetworkPrefabs.asset",
    "Assets/Settings/UniversalRenderPipelineGlobalSettings.asset", "ProjectSettings/EditorBuildSettings.asset",
]


def cmd_clean_generated(_):
    """Reverts generated output to the committed version (run before committing on an agent branch)."""
    existing = [p for p in GENERATED if os.path.exists(os.path.join(ROOT, p))]
    tracked = subprocess.run(["git", "ls-files", "--", *existing], cwd=ROOT, capture_output=True, text=True).stdout.split()
    if tracked:
        subprocess.run(["git", "checkout", "--", *existing], cwd=ROOT, capture_output=True)
    subprocess.run(["git", "clean", "-fdq", "--", *existing], cwd=ROOT)
    log("[lf] clean-generated: generated scene/prefabs/materials/settings reset to the committed version")
    return 0


WORKTREES = os.environ.get("LUMENFALL_WORKTREES", os.path.join(os.path.expanduser("~"), "LumenfallWorktrees"))


def cmd_worktree(args):
    """Separate checkouts for parallel agents, outside OneDrive, with Unity's Library copied in so
    the first headless run doesn't re-import everything."""
    def git(*a, cwd=ROOT):
        return subprocess.run(["git", *a], cwd=cwd, capture_output=True, text=True)

    if args.action == "list":
        log(git("worktree", "list").stdout.rstrip())
        return 0
    if not args.name:
        sys.exit("worktree add/remove needs a name")
    path = os.path.join(WORKTREES, args.name)
    branch = args.branch or f"agent/{args.name}"

    if args.action == "remove":
        git("worktree", "remove", "--force", path)
        if os.path.exists(path):
            # Unity leaves read-only files in Library that make git's delete fail partway.
            import shutil, stat
            def force(func, p, _exc):
                os.chmod(p, stat.S_IWRITE)
                func(p)
            shutil.rmtree(path, onerror=force)
        git("worktree", "prune")
        if os.path.exists(path):
            log(f"[lf] could not fully remove {path}")
            return 1
        log(f"[lf] removed {path} (branch {branch} kept)")
        return 0

    os.makedirs(WORKTREES, exist_ok=True)
    base = args.base or git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
    exists = git("rev-parse", "--verify", "--quiet", branch).returncode == 0
    r = git("worktree", "add", path, branch) if exists else git("worktree", "add", "-b", branch, path, base)
    if r.returncode != 0:
        sys.exit(r.stderr)
    # Copy only the package cache (the big download). Copying the asset database from a running
    # editor gives an inconsistent snapshot: headless builds then save prefabs with broken script refs.
    src = os.path.join(ROOT, "Library", "PackageCache")
    if os.path.isdir(src) and not os.path.isdir(os.path.join(path, "Library", "PackageCache")):
        log("[lf] copying Unity package cache (skips re-downloading packages) ...")
        # robocopy exit codes below 8 mean success.
        rc = subprocess.run(["robocopy", src, os.path.join(path, "Library", "PackageCache"), "/E", "/MT:16", "/NFL", "/NDL", "/NJH", "/NJS", "/NP",
                             # Exclude only Unity's own lock files (a "*lock*" pattern also drops ColorBlock.cs etc.).
                             "/XF", "ArtifactDB-lock", "SourceAssetDB-lock"], capture_output=True).returncode
        if rc >= 8:
            log(f"[lf] package cache copy failed (robocopy {rc}); Unity will download packages on first run")
    log(f"[lf] worktree ready: {path} on branch {branch} (from {base})")
    log(f"[lf] run tools there with: python \"{os.path.join(path, 'tools', 'lf.py')}\" check")
    return 0


def cmd_mcp(args):
    data = mcp().call(args.tool, json.loads(args.json) if args.json else {})
    log(json.dumps(data, indent=1))
    return 0


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("compile")
    t = sub.add_parser("test")
    t.add_argument("--mode", default="EditMode", choices=["EditMode", "PlayMode"])
    sub.add_parser("scene")
    sub.add_parser("player")
    s = sub.add_parser("smoke")
    s.add_argument("--seconds", type=int, default=130)
    s.add_argument("--build", action="store_true", help="rebuild the player first")
    s.add_argument("--online", action="store_true", help="connect through Unity Relay with a join code")
    sh = sub.add_parser("shot")
    sh.add_argument("--seconds", type=int, default=10)
    sh.add_argument("--smoketest", action="store_true", help="raise a beacon and stand in front of it")
    sh.add_argument("--coop", type=int, default=0, metavar="N", help="also join N headless teammates (shows the co-op HUD)")
    sh.add_argument("--out")
    sh.add_argument("--build", action="store_true")
    pk = sub.add_parser("package")
    pk.add_argument("--build", action="store_true", help="rebuild the player first")
    c = sub.add_parser("check")
    c.add_argument("--full", action="store_true", help="also rebuild the player and run the smoke test")
    c.add_argument("--mode", default="EditMode")
    c.add_argument("--seconds", type=int, default=130)
    c.add_argument("--online", action="store_true", help="with --full: smoke through Unity Relay")
    sub.add_parser("clean-generated")
    w = sub.add_parser("worktree")
    w.add_argument("action", choices=["add", "remove", "list"])
    w.add_argument("name", nargs="?")
    w.add_argument("--branch", help="branch to use (default agent/<name>)")
    w.add_argument("--base", help="branch to start from (default: current)")
    m = sub.add_parser("mcp")
    m.add_argument("tool")
    m.add_argument("json", nargs="?")
    args = p.parse_args()
    sys.exit(globals()["cmd_" + args.command.replace("-", "_")](args))


if __name__ == "__main__":
    main()
