#!/bin/sh
set -eu
dir=$(mktemp -d)
echo "Temporary model directory: $dir"
mkdir "$dir/model"
npm install --prefix "$dir" onnxruntime-web@1.31.1
for f in encoder_model_quantized.onnx decoder_model_merged_quantized.onnx; do
 curl -fsSL --retry 2 "https://huggingface.co/Xenova/whisper-tiny/resolve/5332fcc35e32a33b86612b9a57a89be7906102b1/onnx/$f" -o "$dir/model/$f"
done
node scripts/whisper.mjs "$dir"
