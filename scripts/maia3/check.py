# Runs the official Maia-3 code (PyTorch) and our ONNX file on positions from random games, checks they agree,
# and writes tests/fixtures/maia3-reference.json for tests/bots/maia.test.ts.
# Usage: MAIA3_SRC=<clone of github.com/CSSLab/maia3> python check.py maia3-5m maia3-5m.pt public/models/maia3-5m.onnx tests/fixtures/maia3-reference.json
import os, sys, argparse, json, random, torch, numpy as np, onnxruntime as ort, chess
from collections import deque
sys.path.insert(0, os.environ['MAIA3_SRC'])
from maia3.models import MAIA3Model
from maia3.model_registry import resolve_model_spec
from maia3.dataset import tokenize_board, get_legal_moves_mask, get_historical_tokens
from maia3.utils import get_all_possible_moves, mirror_move
name, ckpt, onnxp, outp = sys.argv[1:5]
cfg = argparse.Namespace(**resolve_model_spec(name).config)
m = MAIA3Model(cfg); sd = torch.load(ckpt, map_location='cpu', weights_only=True); sd = sd.get('model_state_dict', sd)
m.load_state_dict({k.replace('smolgen','gab'):v for k,v in sd.items()}); m.eval()
sess = ort.InferenceSession(onnxp)
allm = get_all_possible_moves(); d = {u:i for i,u in enumerate(allm)}
random.seed(1); out = []; maxdiff = 0
for g in range(12):
    b = chess.Board(); hist = deque([tokenize_board(b)], maxlen=8); moves = []
    for ply in range(random.randint(0, 60)):
        if b.is_game_over(): break
        mv = random.choice(list(b.legal_moves)); b.push(mv); moves.append(mv.uci()); hist.append(tokenize_board(b))
    if b.is_game_over(): continue
    for use_hist in (False, True):
        h = hist if use_hist else deque([tokenize_board(b)], maxlen=8)
        tok = get_historical_tokens(h, cfg, 0, 0, 0, 0)[:, :96].unsqueeze(0)
        for elo in (600, 1500, 2400):
            se = torch.tensor([elo]); oe = torch.tensor([elo])
            with torch.no_grad(): lm, lv, _ = m(tok, se, oe)
            o = sess.run(None, {'tokens': tok.numpy(), 'self_elo': se.numpy(), 'oppo_elo': oe.numpy()})
            maxdiff = max(maxdiff, float(np.abs(o[0] - lm.numpy()).max()))
            mask = get_legal_moves_mask(b, d)
            lg = lm[0].masked_fill(~mask, float('-inf')); p = torch.softmax(lg, -1)
            tp, ti = torch.topk(p, 5)
            top = []
            for pr, i in zip(tp.tolist(), ti.tolist()):
                u = allm[i]; u = mirror_move(u) if b.turn == chess.BLACK else u
                top.append([u, round(pr, 5)])
            wdl = torch.softmax(lv[0], -1).tolist()
            out.append({'moves': moves, 'history': use_hist, 'elo': elo, 'top': top, 'value': [round(x,5) for x in wdl]})
print('positions', len(out), 'max logit diff torch vs onnx', maxdiff)
json.dump(out, open(outp, 'w'))
