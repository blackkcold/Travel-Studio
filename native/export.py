"""Offline conversion from an already provisioned, reviewed DA2 Small HF snapshot.
No user photos required. Inspect the export and compare against the host runtime before release.
"""
import argparse
import os
from pathlib import Path

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('target', choices=['android', 'apple', 'windows'])
    p.add_argument('snapshot', type=Path, help='Local directory of Depth-Anything-V2-Small-hf')
    p.add_argument('dest', type=Path)
    a = p.parse_args()
    os.environ['HF_HUB_OFFLINE'] = '1'
    import torch
    from transformers import AutoModelForDepthEstimation

    dest = a.dest / {'android':'depth.tflite', 'apple':'depth.mlpackage', 'windows':'depth.onnx'}[a.target]
    if dest.exists():
        p.error('Choose a new output directory.')
    a.dest.mkdir(parents=True, exist_ok=True)
    source = AutoModelForDepthEstimation.from_pretrained(
        str(a.snapshot.resolve()), local_files_only=True, trust_remote_code=False, use_safetensors=True
    ).eval().float()
    if source.config.model_type != 'depth_anything' or source.config.backbone_config.hidden_size != 384:
        p.error('Expected a Depth Anything Small checkpoint.')
    if getattr(source.config, 'depth_estimation_type', 'relative') != 'relative':
        p.error('Use the relative inverse-depth checkpoint.')

    class Export(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.source = source
        def forward(self, x):
            return self.source(pixel_values=x, return_dict=False)[0]

    net = Export().eval()
    x = torch.randn(1, 3, 518, 518, generator=torch.Generator().manual_seed(13))
    with torch.no_grad():
        ref = net(x)
        if tuple(ref.shape) != (1, 518, 518) or not torch.isfinite(ref).all():
            raise ValueError('Unexpected output tensor')
        if a.target == 'android':
            import litert_torch
            litert_torch.convert(net, (x,)).export(str(dest))
        elif a.target == 'apple':
            import coremltools as ct
            import numpy as np
            # This package is fixed at 37 x 37 patches. JIT would otherwise
            # insert an unsupported bicubic interpolation of the 37 x 37
            # positional table back onto itself. Check exact eager parity.
            emb = source.backbone.embeddings
            if emb.patch_size != 14 or emb.position_embeddings.shape[1] != 1370:
                raise ValueError("Unexpected positional grid for the fixed Apple model")
            emb.interpolate_pos_encoding = lambda embeddings, height, width: emb.position_embeddings
            torch.testing.assert_close(net(x), ref, rtol=0, atol=0)
            traced = torch.jit.trace(net, x, strict=False)
            torch.testing.assert_close(traced(x), ref, rtol=1e-4, atol=1e-4)
            model = ct.convert(traced, convert_to='mlprogram',
                inputs=[ct.TensorType(name='pixel_values', shape=x.shape, dtype=np.float32)],
                outputs=[ct.TensorType(name='predicted_depth', dtype=np.float32)],
                compute_precision=ct.precision.FLOAT16)
            model.save(str(dest))
        else:
            torch.onnx.export(net, x, str(dest), input_names=['pixel_values'],
                              output_names=['predicted_depth'], opset_version=17, dynamo=False)
    # Independent raw FP32 reference for validating each platform's exported graph.
    x.cpu().numpy().astype('<f4').tofile(a.dest / 'input.f32')
    ref.cpu().numpy().astype('<f4').tofile(a.dest / 'reference.f32')
    print(dest)

if __name__ == '__main__':
    main()
