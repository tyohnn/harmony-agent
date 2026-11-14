#!/usr/bin/env python3
"""녹화(recordings/*.jsonl)의 result 메시지에서 비용 · 토큰 · 시간을 모은다.
같은 세션의 둘째 result 는 누계일 수 있어(findings 18줄), 앞 result 와의 차이(delta)도 함께 낸다.
사용: python3 -I extract_recordings.py /home/user/os-playground/recordings > recordings.json
"""
import json, sys, os, glob, statistics

def results(path):
    out = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            try:
                o = json.loads(line)
            except Exception:
                continue
            raw = (o.get("event") or {}).get("raw") if o.get("kind") == "event" else None
            if not raw:
                raw = o.get("raw") if isinstance(o.get("raw"), dict) else None
            if raw and raw.get("type") == "result":
                out.append(raw)
    return out

rows = []
for p in sorted(glob.glob(os.path.join(sys.argv[1], "*.jsonl"))):
    prev = None
    for i, r in enumerate(results(p)):
        u = r.get("usage", {})
        models = {k: {"cost": v.get("costUSD"), "in": v.get("inputTokens"), "out": v.get("outputTokens"),
                      "cr": v.get("cacheReadInputTokens"), "cw": v.get("cacheCreationInputTokens")}
                  for k, v in (r.get("modelUsage") or {}).items()}
        row = {"file": os.path.basename(p), "idx": i, "cost": r.get("total_cost_usd"),
               "dur_ms": r.get("duration_ms"), "api_ms": r.get("duration_api_ms"), "turns": r.get("num_turns"),
               "in": u.get("input_tokens"), "out": u.get("output_tokens"),
               "cr": u.get("cache_read_input_tokens"), "cw": u.get("cache_creation_input_tokens"),
               "models": models}
        if prev is not None:
            row["cost_delta"] = round(row["cost"] - prev["cost"], 6)
        prev = row
        rows.append(row)

def q(xs, p):
    xs = sorted(xs)
    if not xs:
        return None
    k = (len(xs) - 1) * p
    lo, hi = int(k), min(int(k) + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)

def main_model(r):
    # 비용이 가장 큰 모델을 그 차례의 모델로 본다(자동 분류기의 Haiku 를 빼려고)
    m = max(r["models"].items(), key=lambda kv: kv[1]["cost"] or 0)[0] if r["models"] else "?"
    # AI Gateway 를 지난 녹화는 "anthropic/claude-opus-5.5" 로 적힌다. 같은 모델로 묶는다
    return m.replace("anthropic/", "").replace(".", "-")

groups = {}
for r in rows:
    m = main_model(r)
    c = r.get("cost_delta", r["cost"])  # 누계면 차이를 쓴다
    groups.setdefault(m, []).append({**r, "turn_cost": c})

summary = {}
for m, rs in groups.items():
    cs = [x["turn_cost"] for x in rs]
    ds = [x["dur_ms"] / 1000 for x in rs if x["dur_ms"]]
    ts = [x["turns"] for x in rs if x["turns"]]
    ctx = [(x["in"] or 0) + (x["cr"] or 0) + (x["cw"] or 0) for x in rs]
    outs = [x["out"] or 0 for x in rs]
    summary[m] = {"n": len(rs), "cost_median": q(cs, .5), "cost_p90": q(cs, .9), "cost_max": max(cs),
                  "dur_median_s": q(ds, .5), "dur_p90_s": q(ds, .9),
                  "turns_median": q(ts, .5), "turns_p90": q(ts, .9),
                  "input_all_median": q(ctx, .5), "input_all_p90": q(ctx, .9),
                  "out_median": q(outs, .5), "out_p90": q(outs, .9),
                  "cache_read_share": sum(x["cr"] or 0 for x in rs) / max(1, sum(ctx)),
                  "cache_write_share": sum(x["cw"] or 0 for x in rs) / max(1, sum(ctx)),
                  "cost_total": sum(cs)}
json.dump({"rows": rows, "summary": summary}, sys.stdout, ensure_ascii=False, indent=1)
