"""Kring AI-moderatie: draait volledig lokaal, gratis, zonder externe API.

- Beelden: NudeNet (open source) herkent naaktheid.
- Tekst:   meertalig toxiciteitsmodel (ook Nederlands), via ONNX Runtime.
"""
import os
import tempfile

import numpy as np
import onnxruntime as ort
from fastapi import FastAPI, File, UploadFile
from nudenet import NudeDetector
from pydantic import BaseModel
from tokenizers import Tokenizer

_LOCAL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "text")
MODEL_DIR = os.environ.get("TEXT_MODEL_DIR") or (_LOCAL if os.path.exists(_LOCAL) else "/models/text")

app = FastAPI(title="Kring AI-moderatie")
nude = NudeDetector()
tok = Tokenizer.from_file(os.path.join(MODEL_DIR, "tokenizer.json"))
tok.enable_truncation(max_length=256)
sess = ort.InferenceSession(os.path.join(MODEL_DIR, "model.onnx"), providers=["CPUExecutionProvider"])
INPUTS = {i.name for i in sess.get_inputs()}

# Klassen van NudeNet die als expliciet gelden
EXPLICIT = {
    "FEMALE_GENITALIA_EXPOSED", "MALE_GENITALIA_EXPOSED", "ANUS_EXPOSED",
    "FEMALE_BREAST_EXPOSED",
}
SUGGESTIVE = {"BUTTOCKS_EXPOSED"}


class TextIn(BaseModel):
    text: str


@app.get("/health")
def health():
    return {"ok": True}


@app.post("/text")
def text(body: TextIn):
    t = (body.text or "").strip()
    if not t:
        return {"toxic": 0.0}
    enc = tok.encode(t)
    feed = {
        "input_ids": np.array([enc.ids], dtype=np.int64),
        "attention_mask": np.array([enc.attention_mask], dtype=np.int64),
    }
    feed = {k: v for k, v in feed.items() if k in INPUTS}
    logits = sess.run(None, feed)[0][0]
    p = np.exp(logits - logits.max())
    p = p / p.sum()
    return {"toxic": round(float(p[0]), 4)}  # label 0 = toxic


@app.post("/image")
async def image(file: UploadFile = File(...)):
    data = await file.read()
    # delete=False + manual cleanup, because Windows can't reopen an open temp file
    f = tempfile.NamedTemporaryFile(suffix=".jpg", delete=False)
    try:
        f.write(data)
        f.close()
        found = nude.detect(f.name)
    finally:
        try:
            os.remove(f.name)
        except OSError:
            pass
    explicit = max([d["score"] for d in found if d["class"] in EXPLICIT] or [0.0])
    suggestive = max([d["score"] for d in found if d["class"] in SUGGESTIVE] or [0.0])
    labels = sorted({d["class"] for d in found if d["score"] >= 0.4 and d["class"] in EXPLICIT | SUGGESTIVE})
    return {"explicit": round(float(explicit), 4), "suggestive": round(float(suggestive), 4), "labels": labels}
