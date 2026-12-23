#!/usr/bin/env bash
# Serve the same pinned, verified model from Pages and packaged installations.
set -euo pipefail
file=public/models/depth-anything-v2-small-uint8.onnx
sha=fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d
url=https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx
verify() {
  if command -v sha256sum >/dev/null; then echo "$sha  $1" | sha256sum -c -
  else echo "$sha  $1" | shasum -a 256 -c -; fi
}
if [[ ! -f "$file" ]]; then
  temp=$(mktemp)
  trap 'rm -f "$temp"' EXIT
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 --max-time 150 "$url" -o "$temp"
  verify "$temp"
  install -m 644 "$temp" "$file"
fi
verify "$file"

# Bundle a same-origin fp16 graph for WebGPU. Reuse a verified local copy when offline.
node scripts/prepare-gpu-depth.mjs fp16
