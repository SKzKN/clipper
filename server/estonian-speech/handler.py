"""Estonian speech to text for Zhorts, as a RunPod serverless worker.

Runs TalTech's open model (MIT) in whisper.cpp's own server, kept loaded between requests.
In:  {"audio": base64 of a 16 kHz mono 16-bit WAV, up to 2 minutes}
Out: {"words": [[start, end, "word"], ...]}  (seconds)
"""
import base64
import json
import os
import subprocess
import time
import urllib.request
import uuid

import runpod

MODEL = os.environ.get("MODEL_PATH", "/model.bin")
SERVER = os.environ.get("WHISPER_SERVER", "whisper-server")
PORT = int(os.environ.get("WHISPER_PORT", "8178"))
URL = f"http://127.0.0.1:{PORT}"
MAX_BYTES = 8 * 1024 * 1024


def start():
    proc = subprocess.Popen([SERVER, "-m", MODEL, "-l", "et", "--host", "127.0.0.1", "--port", str(PORT)])
    for _ in range(600):
        if proc.poll() is not None:
            raise RuntimeError(f"whisper-server stopped with code {proc.returncode}")
        try:
            with urllib.request.urlopen(f"{URL}/health", timeout=2) as r:
                if r.status == 200:
                    return proc
        except OSError:
            pass
        time.sleep(0.2)
    proc.kill()
    raise RuntimeError("whisper-server did not start")


def ask(wav):
    edge = uuid.uuid4().hex
    fields = {"response_format": "verbose_json", "language": "et", "temperature": "0.0", "split_on_word": "true"}
    body = b"".join(f'--{edge}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items())
    body += f'--{edge}\r\nContent-Disposition: form-data; name="file"; filename="speech.wav"\r\nContent-Type: audio/wav\r\n\r\n'.encode()
    body += wav + f"\r\n--{edge}--\r\n".encode()
    req = urllib.request.Request(f"{URL}/inference", body, {"Content-Type": f"multipart/form-data; boundary={edge}"})
    with urllib.request.urlopen(req, timeout=110) as r:
        return json.load(r)


def join_words(segments):
    """The model writes pieces of words; a piece that starts with a space starts a new word."""
    words = []
    for seg in segments:
        fresh = True
        for t in seg.get("words", []):
            text = t["word"]
            if not text.strip():
                continue
            if fresh or text[0].isspace() or not words:
                words.append([t["start"], t["end"], text.strip()])
            else:
                words[-1][1] = t["end"]
                words[-1][2] += text.strip()
            fresh = False
    return [[round(a, 2), round(max(a, b), 2), w] for a, b, w in words]


def handler(job):
    wav = base64.b64decode(job["input"]["audio"], validate=True)
    if len(wav) > MAX_BYTES or wav[:4] != b"RIFF":
        raise ValueError("send a WAV of up to 2 minutes")
    return {"words": join_words(ask(wav).get("segments", []))}


if __name__ == "__main__":
    start()
    runpod.serverless.start({"handler": handler})
