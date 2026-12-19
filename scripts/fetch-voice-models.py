"""Fetch and verify the build-only voices and Indic ONNX runtime outside the app."""
import argparse
from hashlib import sha256
from pathlib import Path
import json
import subprocess

KOKORO = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
INDIC = {
    "hindi": ("0ec944736087f6815201c3efc6403e58b24ae091",
              "38a556de554e0ff1d0b8e7b906b9d485fd8bfce5c1ed02c48975fb317dff6866"),
    "kannada": ("94eeabb26d06168ea4c9a0e5fe0b0cefa7a65bfa",
                "756eac47f4aa7bf665a2e6a75b19dfaf7be0eb298514ab8362a56829cdc9cc3e"),
}


def fetch(url, dest, digest):
    if dest.is_file() and sha256(dest.read_bytes()).hexdigest() == digest:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    try:
        subprocess.run(["curl", "-fsSL", "--retry", "3", "--max-time", "300",
                        "--proto", "=https", "-o", tmp, url], check=True)
        if sha256(tmp.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Unexpected content for {dest.name}")
        tmp.replace(dest)
    finally:
        tmp.unlink(missing_ok=True)


def prepare(root):
    fetch(KOKORO + "kokoro-v1.0.int8.onnx", root / "model.onnx",
          "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb")
    fetch(KOKORO + "voices-v1.0.bin", root / "voices.bin",
          "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d")
    for language, (revision, digest) in INDIC.items():
        base = f"https://huggingface.co/sulabhkatiyar/indic-tiny-tts-{language}/resolve/{revision}/"
        folder = root / language
        manifest = folder / "MANIFEST.json"
        fetch(base + manifest.name, manifest, digest)
        for path, checksum in json.loads(manifest.read_text())["files"].items():
            # The two model releases share the same native-script frontend and ONNX runtime.
            runtime = language == "hindi" and path.startswith("indic_tiny_tts/") and not path.startswith(
                ("indic_tiny_tts/vendor/", "indic_tiny_tts/model/"))
            if runtime or path.startswith("onnx/") or path in ("config.json", "LICENSE.md"):
                fetch(base + path, folder / path, checksum)
    print("Verified model files and runtime.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model_dir", type=Path)
    prepare(parser.parse_args().model_dir)
