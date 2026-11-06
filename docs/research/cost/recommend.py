#!/usr/bin/env python3
"""추천 과금(기본료 + 변호사 좌석 + 포함 크레딧 + 초과 크레딧)의 마진과 변호사 한 명의 월 청구액.
python3 -I recommend.py"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cost_model as cm

K = 2.5                      # 표준 단가 = 80% 적중 기준 원가 × 2.5
BASE, SEAT, INCLUDED = 200, 150, 100   # $/월
print("## 추천 과금의 마진(Sonnet 위주, 표준 단가 = 80% 기준 원가 × 2.5)\n")
print("| 시나리오 | 월 매출 $ | ₩(만) | 변호사당 ₩(만) | 실제 캐시 50% | 80% | 90% | 증분 |")
print("|---|---|---|---|---|---|---|---|")
for sn, s in cm.SCENARIOS.items():
    ref = cm.scenario(sn, cm.SONNET, 0.8)["total"]
    rev = BASE + SEAT * s["lawyers"] + max(0, ref * K - INCLUDED * s["lawyers"])
    ms = []
    for h in [0.5, 0.8, 0.9, "inc"]:
        cost = cm.scenario(sn, cm.SONNET, h)["total"] + cm.platform_fixed() / cm.N_ORGS
        ms.append(f"{(rev - cost) / rev:.0%}")
    print(f"| {sn} | {rev:,.0f} | {rev*cm.KRW/1e4:,.0f} | {rev*cm.KRW/1e4/s['lawyers']:,.0f} | " + " | ".join(ms) + " |")

print("\n## 차례 유형별 표준 단가(1 크레딧 = ₩100)\n")
print("| 유형 | 기준 원가 $ | 표준 단가 $ | ₩ | 크레딧 |")
print("|---|---|---|---|---|")
infra = cm.sandbox_cost_per_turn() + cm.function_cost_per_turn()
for k, t in cm.TURN_TYPES.items():
    c = sum(w * cm.turn_model_cost(t, m, 0.8) for m, w in cm.MIXES[cm.SONNET][k].items()) + infra
    print(f"| {k} {t['name']} | {c:.3f} | {c*K:.2f} | {c*K*cm.KRW:,.0f} | {c*K*cm.KRW/100:,.0f} |")

print("\n## 변호사 한 명이 하루 N 차례 쓸 때(유형 비율 그대로, 22일)\n")
print("| 하루 차례 | 월 원가 $(80%) | 월 원가 $(증분) | 월 청구 $ | 월 청구 ₩(만) |")
print("|---|---|---|---|---|")
per80 = cm.model_cost_per_turn(cm.SONNET, 0.8) + infra
perinc = cm.model_cost_per_turn(cm.SONNET, "inc") + infra
for n in [2, 5, 10, 20, 40]:
    t = n * cm.DAYS_PER_MONTH
    bill = SEAT + max(0, per80 * K * t - INCLUDED)
    print(f"| {n} | {per80*t:,.0f} | {perinc*t:,.0f} | {bill:,.0f} | {bill*cm.KRW/1e4:,.0f} |")

print("\n## 폭주 차례 하나(Opus, 호출 100번, 문맥 평균 50만)\n")
run = dict(calls=100, ctx0=100_000, ctx1=900_000, out_per_call=1000)
for h in [0.8, "inc"]:
    print(f"- 캐시 {h}: ${cm.turn_model_cost(run, 'opus', h):.1f}")
