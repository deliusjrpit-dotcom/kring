FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir nudenet==3.4.2 onnxruntime tokenizers fastapi uvicorn python-multipart numpy \
 && python -c "from nudenet import NudeDetector; NudeDetector()"
# Meertalig toxiciteitsmodel (ook Nederlands), ONNX-versie van citizenlab/distilbert-base-multilingual-cased-toxicity
ADD https://huggingface.co/tanishq26/distilbert-base-multilingual-cased-toxicity-onnx/resolve/main/model.onnx /models/text/model.onnx
ADD https://huggingface.co/tanishq26/distilbert-base-multilingual-cased-toxicity-onnx/resolve/main/tokenizer.json /models/text/tokenizer.json
COPY app.py .
EXPOSE 8000
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
