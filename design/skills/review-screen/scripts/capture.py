#!/usr/bin/env python3
"""capture.py: turn a PDF or a web page into PNGs an agent can open and judge.

Part of the Laticent design kit's `review-screen` skill (Apache-2.0). capture.mjs is the same tool
in Node, with the same commands, flags, file names, output lines and exit codes; change both
together. The rules they share are the small pure functions below, and a test runs each one
through both languages.

  python3 capture.py pdf  <file.pdf> [--out DIR] [--pages 1,3-5] [--max-edge N] [--engine auto|poppler|mupdf]
  python3 capture.py web  <url|file> [--out DIR] [--widths 1440,820,390] [--modes light,dark] [--zoom 1,2]
                                     [--height N] [--full] [--wait SELECTOR] [--delay MS] [--storage KEY=VALUE]
  python3 capture.py doctor          what this machine can capture, and what to install

Every image it writes is at most --max-edge pixels on each side (default 1920): large enough to
read a footnote, small enough that agents do not downscale or reject it. PDF pages are rendered at
that size from the vector source, never shrunk from a bigger bitmap. A web viewport larger than the
cap is refused; a page taller than its viewport is captured whole with --full, in tiles.

Engines, in the order `auto` tries them:
  PDF  poppler  `pdftoppm` on PATH. Fastest, the most exact.
       mupdf    PyMuPDF (pip install pymupdf): a wheel with no system packages to install.
  Web  Playwright's Chromium (pip install playwright, then `playwright install chromium`).
The engine is printed on every run. Pin it with --engine when comparing two runs pixel for pixel.
A browser that is already installed can be used with --chrome PATH or CHROME_PATH.

Output: one PNG per page / per width x mode x zoom (and per tile with --full), named
<stem>-p001.png or <stem>-1440-light.png, then one `wrote <path> <w>x<h>` line each, then
`engine <name>`. Exit 0 on success, 1 on a capture error, 2 on bad usage or a missing dependency.
"""

import math
import os
import re
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor, wait
from pathlib import Path

DEFAULTS = {"max_edge": 1920, "widths": [1440, 820, 390], "modes": ["light", "dark"], "zoom": [1], "delay": 0}
USAGE = """usage:
  capture pdf <file.pdf> [--out DIR] [--pages 1,3-5] [--max-edge N] [--engine auto|poppler|pdfjs|mupdf]
  capture web <url|file> [--out DIR] [--widths 1440,820,390] [--modes light,dark] [--zoom 1,2]
                         [--height N] [--full] [--wait SELECTOR] [--delay MS] [--storage KEY=VALUE] [--max-edge N]
  capture doctor
flags for both: --chrome PATH (a Chrome or Chromium to use instead of Playwright's)"""


class UsageError(Exception):
    pass


class Interrupted(Exception):
    """A capture stopped by a signal; `code` is the exit status (130 for Ctrl-C, 143 for SIGTERM)."""
    def __init__(self, code):
        super().__init__(code)
        self.code = code


# The PDF engines both scripts name; each runs auto, poppler and its own fallback (mupdf here, pdfjs in capture.mjs).
ENGINES = ("auto", "poppler", "pdfjs", "mupdf")


def round_half_up(x):
    """Round half up, the same in both languages (Python's round() rounds half to even)."""
    return int(math.floor(x + 0.5))


def num(n):
    """A whole float as an int, so 2.0 prints as 2, the way JavaScript prints it."""
    return int(n) if float(n).is_integer() else n


def parse_pages(spec, count):
    """A page list "1,3-5" as sorted, unique, 1-based page numbers within 1..count."""
    if not spec:
        return list(range(1, count + 1))
    pages = set()
    for part in str(spec).split(","):
        m = re.fullmatch(r"\s*(\d+)\s*(?:-\s*(\d+)\s*)?", part)
        if not m:
            raise UsageError(f'--pages: "{part}" is not a page or a range')
        a = int(m.group(1))
        b = int(m.group(2)) if m.group(2) else a
        pages.update(p for p in range(min(a, b), max(a, b) + 1) if 1 <= p <= count)
    if not pages:
        raise UsageError(f"--pages {spec}: no page between 1 and {count}")
    return sorted(pages)


def parse_number(flag, text, decimal=False, min=0):
    """One number flag: a whole number unless `decimal`, at least `min`."""
    pattern = r"\s*\d+(?:\.\d+)?\s*" if decimal else r"\s*\d+\s*"
    if not re.fullmatch(pattern, str(text)):
        raise UsageError(f'{flag}: "{text}" is not a {"number" if decimal else "whole number"}')
    n = num(float(text))
    if n < min:
        raise UsageError(f"{flag} must be at least {num(min)}")
    return n


def parse_number_list(flag, text, decimal=False, min=0):
    """A comma list of number flags; an empty list is refused, not read as "none"."""
    if not str(text).strip():
        raise UsageError(f"{flag} needs at least one value")
    return [parse_number(flag, p, decimal, min) for p in str(text).split(",")]


def default_height(width):
    """The viewport height a width gets when --height is not given: desktop, tablet, phone."""
    return 900 if width >= 1024 else 1180 if width >= 700 else 844


def is_url(target):
    """Whether a web target is a URL (scheme://, about:, data:) rather than a local file."""
    return bool(re.match(r"[a-z][a-z0-9+.-]*://", target, re.I) or re.match(r"(about|data):", target, re.I))


def stem_of(target):
    """A file-name stem for a target: a URL's text after its scheme, or a file's name without extension."""
    if is_url(target):
        text = re.sub(r"[?#].*$", "", re.sub(r"^[a-z][a-z0-9+.-]*:(//)?", "", target, flags=re.I), flags=re.S)
    else:
        text = re.sub(r"\.[A-Za-z0-9]+$", "", re.split(r"[\\/]", target)[-1])
    return re.sub(r"[^A-Za-z0-9]+", "-", text).strip("-") or "page"


def file_url(absolute):
    """A local file as the file: URL the browser opens, percent-encoded (spaces, #, non-ASCII)."""
    return Path(absolute).as_uri()


def wrote_line(file, width, height):
    """The line printed for each image written."""
    return f"wrote {file} {width}x{height}"


def poppler_batches(pages, workers):
    """Pages split for pdftoppm: `workers` contiguous shares of the page list, each a list of [first, last]
    runs (a gap in the pages starts a new run, since one call renders one range)."""
    share = math.ceil(len(pages) / max(1, min(workers, len(pages))))
    batches = []
    for i in range(0, len(pages), share):
        runs = []
        for p in pages[i:i + share]:
            if runs and p == runs[-1][1] + 1:
                runs[-1][1] = p
            else:
                runs.append([p, p])
        batches.append(runs)
    return batches


def shot_name(stem, width, mode, zoom):
    """The name of one web capture, before `.png`."""
    return f"{stem}-{num(width)}-{mode}" + ("" if zoom == 1 else f"-zoom{round_half_up(zoom * 100)}")


def viewport_for(width, height, zoom):
    """Browser zoom at Z: the page lays out in width/Z x height/Z CSS pixels, drawn at Z device pixels
    each. Rounded down, so the image is never wider or taller than asked."""
    return {"width": int(math.floor(width / zoom)), "height": int(math.floor(height / zoom))}


def tiles(total, max_edge, zoom):
    """The tiles of a page `total` CSS pixels tall, as [top, height] pairs of at most max_edge device pixels."""
    tile = max(1, int(math.floor(max_edge / zoom)))
    return [[y, min(tile, total - y)] for y in range(0, total, tile)]


def parse_args(argv):
    command = argv[0] if argv else None
    target = argv[1] if len(argv) > 1 else None
    rest = argv[2:]
    opts = {"command": command, "target": target, "out": "captures", "max_edge": DEFAULTS["max_edge"],
            "engine": "auto", "full": False, "pages": None, "widths": None, "modes": None, "zoom": None,
            "height": None, "wait": None, "delay": DEFAULTS["delay"], "storage": [], "chrome": None}
    i = 0

    def value():
        if i + 1 >= len(rest):
            raise UsageError(f"{rest[i]} needs a value")
        return rest[i + 1]

    while i < len(rest):
        flag = rest[i]
        takes = flag not in ("--full",)
        if flag == "--out": opts["out"] = value()
        elif flag == "--pages": opts["pages"] = value()
        elif flag == "--max-edge": opts["max_edge"] = parse_number(flag, value(), min=200)
        elif flag == "--engine": opts["engine"] = value()
        elif flag == "--widths": opts["widths"] = parse_number_list(flag, value(), min=1)
        elif flag == "--modes":
            v = value()
            if not v.strip():
                raise UsageError("--modes needs at least one value")
            opts["modes"] = [s.strip() for s in v.split(",")]
        elif flag == "--zoom": opts["zoom"] = parse_number_list(flag, value(), decimal=True, min=0.25)
        elif flag == "--height": opts["height"] = parse_number(flag, value(), min=1)
        elif flag == "--full": opts["full"] = True
        elif flag == "--wait": opts["wait"] = value()
        elif flag == "--delay": opts["delay"] = parse_number(flag, value())
        elif flag == "--storage":
            pair = value()
            eq = pair.find("=")
            if eq < 1:
                raise UsageError(f'--storage wants KEY=VALUE, got "{pair}"')
            opts["storage"].append([pair[:eq], pair[eq + 1:]])
        elif flag == "--chrome": opts["chrome"] = value()
        else: raise UsageError(f"unknown flag {flag}")
        i += 2 if takes else 1
    if command == "doctor":
        return opts
    if command not in ("pdf", "web") or not target:
        raise UsageError(USAGE)
    for m in opts["modes"] or []:
        if m not in ("light", "dark"):
            raise UsageError(f'--modes: "{m}" is not light or dark')
    if command == "pdf" and opts["engine"] not in ENGINES:
        raise UsageError(f"--engine {opts['engine']}: use auto, poppler, pdfjs (capture.mjs) or mupdf (capture.py)")
    if command == "web":
        for w in opts["widths"] or DEFAULTS["widths"]:
            h = opts["height"] if opts["height"] is not None else default_height(w)
            if w > opts["max_edge"]:
                raise UsageError(f"a {num(w)}px width is over --max-edge {num(opts['max_edge'])}")
            if h > opts["max_edge"] and not opts["full"]:
                raise UsageError(f"a {num(h)}px height is over --max-edge {num(opts['max_edge'])}; use --full to capture a tall page in tiles")
    return opts


# ── Dependencies ──────────────────────────────────────────────────────────────

def has(cmd):
    return shutil.which(cmd) is not None


def try_import(name):
    try:
        return __import__(name)
    except ImportError:
        return None


def launch(pw, opts):
    executable = opts["chrome"] or None
    try:
        return pw.chromium.launch(executable_path=executable)
    except Exception as err:
        if not executable and os.environ.get("CHROME_PATH"):
            return pw.chromium.launch(executable_path=os.environ["CHROME_PATH"])
        first = str(err).splitlines()[0] if str(err) else type(err).__name__
        raise UsageError(f"cannot start Chromium ({first}). Run: playwright install chromium, or pass --chrome PATH")


def wrote(file):
    """Print the line for an image written, with its width and height read from the PNG's IHDR chunk."""
    with open(file, "rb") as f:
        head = f.read(24)
    w, h = struct.unpack(">II", head[16:24])
    print(wrote_line(file, w, h), flush=True)


# ── PDF ───────────────────────────────────────────────────────────────────────

def pdf_poppler(file, opts, stem):
    """pdftoppm parses the whole PDF on every start, so pages go out in runs: each worker renders a
    contiguous range in one call, and up to `workers` run at once."""
    info = subprocess.run(["pdfinfo", file], capture_output=True, text=True, check=True).stdout
    count = int(re.search(r"^Pages:\s+(\d+)", info, re.M).group(1))
    pages = parse_pages(opts["pages"], count)
    workers = min(4, os.cpu_count() or 1)
    # Ctrl-C or SIGTERM stops the workers at once and cleans up, as capture.mjs does. The handler only
    # sets a flag and kills: a KeyboardInterrupt raised mid-thread-start breaks threading's own state.
    # One lock covers "stopped?" and "start a pdftoppm", so a stop cannot slip between them.
    procs, lock, stopped = [], threading.Lock(), []

    def on_signal(signum, _frame):
        with lock:
            stopped.append(signum)
            for p in procs:
                p.kill()

    tmp = tempfile.mkdtemp(prefix=".capture-", dir=opts["out"])
    saved = {sig: signal.signal(sig, on_signal) for sig in (signal.SIGINT, signal.SIGTERM)}
    try:
        def worker(i, runs):
            for first, last in runs:
                with lock:
                    if stopped:
                        return
                    p = subprocess.Popen(["pdftoppm", "-f", str(first), "-l", str(last), "-png", "-scale-to",
                                          str(opts["max_edge"]), file, os.path.join(tmp, f"w{i}")],
                                         stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
                    procs.append(p)
                err = p.communicate()[1]
                if p.returncode != 0 and not stopped:  # report pdftoppm's own words, as capture.mjs does
                    raise RuntimeError(err.strip() or f"pdftoppm exited {p.returncode}")
        batches = poppler_batches(pages, workers)
        with ThreadPoolExecutor(max_workers=len(batches)) as pool:
            futures = [pool.submit(worker, i, runs) for i, runs in enumerate(batches)]
            # Wait in short steps: the OS may hand a signal to a worker thread, and Python runs the
            # handler only when the main thread wakes.
            pending = set(futures)
            while pending:
                _, pending = wait(pending, timeout=0.2)
        if stopped:
            raise Interrupted(130 if stopped[0] == signal.SIGINT else 143)
        for f in futures:
            f.result()  # re-raises a worker's error
        # pdftoppm names its files <prefix>-<page>, zero-padded to its own width; rename to ours, in page order.
        made = {int(re.search(r"-(\d+)\.png$", f).group(1)): f for f in os.listdir(tmp)}
        for p in pages:
            out = os.path.join(opts["out"], f"{stem}-p{p:03d}.png")
            os.replace(os.path.join(tmp, made[p]), out)
            wrote(out)
    finally:
        for sig, handler in saved.items():
            signal.signal(sig, handler)
        shutil.rmtree(tmp, ignore_errors=True)


def pdf_mupdf(file, opts, stem):
    fitz = try_import("pymupdf") or try_import("fitz")
    if not fitz:
        raise UsageError("the mupdf engine needs PyMuPDF: pip install pymupdf")
    doc = fitz.open(file)
    for p in parse_pages(opts["pages"], doc.page_count):
        page = doc[p - 1]
        scale = opts["max_edge"] / max(page.rect.width, page.rect.height)
        out = os.path.join(opts["out"], f"{stem}-p{p:03d}.png")
        page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False).save(out)
        wrote(out)


def capture_pdf(opts):
    file = opts["target"]
    if not os.path.exists(file):
        raise UsageError(f"no such file: {file}")
    os.makedirs(opts["out"], exist_ok=True)  # only once the target exists: a typo makes no folder
    stem = stem_of(file)
    poppler = has("pdftoppm") and has("pdfinfo")
    engine = opts["engine"]
    if engine == "auto":
        engine = "poppler" if poppler else "mupdf"
    if engine == "poppler" and not poppler:
        raise UsageError("the poppler engine needs pdftoppm and pdfinfo (poppler-utils)")
    if engine == "pdfjs":
        raise UsageError("the pdfjs engine is in capture.mjs; here use poppler or mupdf")
    (pdf_poppler if engine == "poppler" else pdf_mupdf)(file, opts, stem)
    print(f"engine {engine}")


# ── Web ───────────────────────────────────────────────────────────────────────

STORAGE_SEED = """pairs => { try { for (const [k, v] of pairs) localStorage.setItem(k, v); } catch (e) {} }"""


def capture_web(opts):
    if not is_url(opts["target"]) and not os.path.exists(opts["target"]):
        raise UsageError(f"no such file: {opts['target']} (a URL needs its scheme, such as http://)")
    os.makedirs(opts["out"], exist_ok=True)
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        raise UsageError("needs Playwright: pip install playwright && playwright install chromium")
    target = opts["target"] if is_url(opts["target"]) else file_url(Path(opts["target"]).resolve())
    stem = stem_of(opts["target"])
    with sync_playwright() as pw:
        browser = launch(pw, opts)
        try:
            for width in opts["widths"] or DEFAULTS["widths"]:
                for mode in opts["modes"] or DEFAULTS["modes"]:
                    for zoom in opts["zoom"] or DEFAULTS["zoom"]:
                        height = opts["height"] if opts["height"] is not None else default_height(width)
                        viewport = viewport_for(width, height, zoom)
                        context = browser.new_context(viewport=viewport, device_scale_factor=zoom, color_scheme=mode)
                        # Seeded before any of the page's own script runs, so a stored theme paints from the start.
                        if opts["storage"]:
                            import json
                            context.add_init_script(f"({STORAGE_SEED})({json.dumps(opts['storage'])})")
                        page = context.new_page()
                        page.goto(target, wait_until="networkidle", timeout=60000)
                        if opts["wait"]:
                            page.wait_for_selector(opts["wait"])
                        page.evaluate("() => document.fonts?.ready.then(() => true)")
                        if opts["delay"]:
                            page.wait_for_timeout(opts["delay"])
                        name = shot_name(stem, width, mode, zoom)
                        if not opts["full"]:
                            out = os.path.join(opts["out"], f"{name}.png")
                            page.screenshot(path=out)
                            wrote(out)
                        else:
                            total = page.evaluate("() => document.documentElement.scrollHeight")
                            for i, (y, h) in enumerate(tiles(total, opts["max_edge"], zoom), start=1):
                                out = os.path.join(opts["out"], f"{name}-tile{i:02d}.png")
                                clip = {"x": 0, "y": y, "width": viewport["width"], "height": h}
                                page.screenshot(path=out, full_page=True, clip=clip)
                                wrote(out)
                        context.close()
        finally:
            browser.close()
    print("engine chromium")


# ── Doctor ────────────────────────────────────────────────────────────────────

def doctor():
    pw_mod = try_import("playwright")
    mupdf = try_import("pymupdf") or try_import("fitz")
    chromium = "no"
    if pw_mod:
        try:
            from playwright.sync_api import sync_playwright
            with sync_playwright() as pw:
                pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None).close()
            chromium = "yes"
        except Exception:
            pass
    poppler = "yes" if has("pdftoppm") and has("pdfinfo") else "no"
    rows = [
        ("python", sys.version.split()[0], ""),
        ("pdftoppm + pdfinfo", poppler, "apt install poppler-utils · brew install poppler"),
        ("playwright", "yes" if pw_mod else "no", "pip install playwright"),
        ("chromium", chromium, "playwright install chromium"),
        ("pymupdf", "yes" if mupdf else "no", "pip install pymupdf"),
    ]
    for what, ok, fix in rows:
        print(f"{what:<20} {ok:<9} {fix if ok == 'no' else ''}".rstrip())
    pdf = poppler == "yes" or bool(mupdf)
    print(f"pdf capture: {'ready' if pdf else 'not ready'}")
    print(f"web capture: {'ready' if chromium == 'yes' else 'not ready'}")
    return 0 if pdf or chromium == "yes" else 2


# ── Main ──────────────────────────────────────────────────────────────────────

def main(argv):
    try:
        if not argv or argv[0] in ("--help", "-h"):
            print(USAGE)
            return 0 if argv else 2
        opts = parse_args(argv)
        if opts["command"] == "doctor":
            return doctor()
        (capture_pdf if opts["command"] == "pdf" else capture_web)(opts)
        return 0
    except Interrupted as err:
        return err.code
    except KeyboardInterrupt:
        return 130
    except UsageError as err:
        # A usage error prints whole (it may be the usage text); anything else, its first line.
        print(f"capture: {err}", file=sys.stderr)
        return 2
    except Exception as err:
        first = str(err).splitlines()[0] if str(err) else type(err).__name__
        print(f"capture: {first}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
