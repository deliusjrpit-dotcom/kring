"""Downloads the text moderation model (about 540 MB) into ai/models/text. Run once."""
import os
import urllib.request

BASE = "https://huggingface.co/tanishq26/distilbert-base-multilingual-cased-toxicity-onnx/resolve/main/"
DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "text")
os.makedirs(DIR, exist_ok=True)
for name in ["tokenizer.json", "model.onnx"]:
    path = os.path.join(DIR, name)
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        print("Already there:", name)
        continue
    print("Downloading", name, "...")
    tmp = path + ".part"
    def hook(blocks, size, total):
        if total > 0:
            print(f"\r  {min(100, blocks * size * 100 // total)}%", end="", flush=True)
    urllib.request.urlretrieve(BASE + name, tmp, hook)
    os.replace(tmp, path)
    print("\r  done      ")
print("Models ready in", DIR)
