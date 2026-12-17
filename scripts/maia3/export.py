# Converts a Maia-3 checkpoint to ONNX for the app.
# Usage: MAIA3_SRC=<clone of github.com/CSSLab/maia3> python export.py maia3-5m maia3-5m.pt public/models/maia3-5m.onnx
import os, sys, argparse, torch, torch.nn as nn
sys.path.insert(0, os.environ['MAIA3_SRC'])
from maia3.models import MAIA3Model
from maia3.model_registry import resolve_model_spec

name, ckpt, out = sys.argv[1], sys.argv[2], sys.argv[3]
spec = resolve_model_spec(name)
cfg = argparse.Namespace(**spec.config)
m = MAIA3Model(cfg)
sd = torch.load(ckpt, map_location='cpu', weights_only=True)
sd = sd.get('model_state_dict', sd)
sd = {k.replace('smolgen', 'gab'): v for k, v in sd.items()}
missing, unexpected = m.load_state_dict(sd, strict=False)
print('missing', missing, 'unexpected', unexpected)
m.eval()
class ManualRMS(nn.Module):
    def __init__(s, r):
        super().__init__(); s.weight = r.weight; s.eps = r.eps if r.eps is not None else torch.finfo(torch.float32).eps
    def forward(s, x):
        return x * torch.rsqrt(x.pow(2).mean(-1, keepdim=True) + s.eps) * s.weight
for mod in list(m.modules()):
    for cname, child in list(mod.named_children()):
        if isinstance(child, nn.RMSNorm): setattr(mod, cname, ManualRMS(child))

class Wrap(nn.Module):
    def __init__(s, m): super().__init__(); s.m = m
    def forward(s, tokens, self_elo, oppo_elo):
        lm, lv, _ = s.m(tokens, self_elo, oppo_elo)
        return lm, lv

w = Wrap(m).eval()
tok = torch.zeros(1, 64, 12 * cfg.history)
se = torch.tensor([1500], dtype=torch.long); oe = torch.tensor([1500], dtype=torch.long)
torch.onnx.export(w, (tok, se, oe), out, input_names=['tokens', 'self_elo', 'oppo_elo'],
                  output_names=['logits_move', 'logits_value'],
                  dynamic_axes={'tokens': {0: 'b'}, 'self_elo': {0: 'b'}, 'oppo_elo': {0: 'b'}, 'logits_move': {0: 'b'}, 'logits_value': {0: 'b'}},
                  opset_version=17, dynamo=False)
print('ok')
