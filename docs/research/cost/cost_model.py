#!/usr/bin/env python3
"""법무법인 시나리오의 원가 · 마진 모델(2026-11-06).

다시 돌리기:  python3 -I cost_model.py          표를 markdown 으로 찍는다
            python3 -I cost_model.py --json   모든 숫자를 JSON 으로

단가는 2026-11-06 에 확인한 공식 가격표다(출처는 단가 옆 주석). 가정은 ⚑ 로 표시했고 이 파일 위쪽에 모았다.
샌드박스에는 공간을 통째로 맞춘다(코디네이터 지시, 2026-11-06): 자리의 공간 · 팀 공간 · 에이전트 공간 · 공유받은 파일이
샌드박스마다 사본으로 들어가므로, 첫 받기 egress 와 스냅숏을 사본 배수로 센다.
"""
import json, sys

# ===========================================================================
# 1. 단가(확인함)
# ===========================================================================
# platform.claude.com/docs/en/about-claude/pricing ($/MTok). 5분 캐시 쓰기를 쓴다(SDK 녹화가 ephemeral_5m)
PRICES = {
    "opus":       dict(i=4.00, w=5.00,  r=0.20, o=20.00),
    "sonnet":     dict(i=2.00, w=2.50,  r=0.10, o=10.00),
    "haiku":      dict(i=0.10, w=0.125, r=0.01, o=0.50),   # 프롬프트 ≤100k
    "haiku_long": dict(i=0.50, w=0.625, r=0.05, o=2.50),   # 프롬프트 >100k
    "fable":      dict(i=10.0, w=12.50, r=0.25, o=50.00),
}
BATCH_DISCOUNT = 0.5
# vercel.com/docs/sandbox/pricing (Pro, iad1)
SBX_CPU_PER_H, SBX_MEM_PER_GBH, SBX_CREATE_PER = 0.128, 0.0212, 0.60 / 1e6
SBX_SNAPSHOT_GBM = 0.08
SBX_EGRESS_GB = 0.15           # Enterprise 단가. Pro 는 Flat Rate CDN(1TB)에 포함 → 보수적으로 이 값
DRIVE_GBM, DRIVE_READ_GB, DRIVE_WRITE_GB = 0.05, 0.0015, 0.004
# vercel.com/docs/functions/usage-and-pricing (iad1)
FN_CPU_PER_H, FN_MEM_PER_GBH, FN_INVOKE_PER = 0.128, 0.0106, 0.60 / 1e6
# supabase.com/pricing (Pro). 한계 단가로 센다(포함량 250GB · 100GB 는 조직 여럿이 나눠 쓴다)
SB_EGRESS_GB, SB_EGRESS_CACHED_GB, SB_STORAGE_GBM = 0.09, 0.03, 0.0213
REGION_MULT = 1.0  # ⚑ 함수의 서울(icn1) 단가는 iad1 의 약 1.32배. 샌드박스의 서울 단가는 찾지 못했다

# ===========================================================================
# 2. 차례 유형 ⚑ (실무 가정. 녹화는 Haiku 시연이라 그대로 쓰지 않는다)
# ===========================================================================
TURN_TYPES = {
    "A": dict(name="짧은 후속(기한 · 메일 초안 · 상태 정리)", share=0.55, calls=5,  ctx0=30_000, ctx1=45_000,  out_per_call=600, active_min=0.5, upload_mb=0.05),
    "B": dict(name="자문 검토(문서 몇 개 → 의견 초안)",      share=0.35, calls=20, ctx0=35_000, ctx1=150_000, out_per_call=750, active_min=4,   upload_mb=0.5),
    "C": dict(name="긴 문서 · 계약서 작성",                 share=0.10, calls=50, ctx0=40_000, ctx1=280_000, out_per_call=800, active_min=15,  upload_mb=2),
}
DEMO = dict(name="녹화 시연(Haiku 중앙값)", share=1, calls=3, ctx0=15_000, ctx1=18_000, out_per_call=160, active_min=0.1, upload_mb=0)
COLD_FIRST = 0.5            # ⚑ 증분 캐시: 차례 첫 호출에서 캐시에 없는 몫
CLASSIFIER_IN, CLASSIFIER_OUT = 3_000, 50   # ⚑ 자동 권한 분류기(Haiku), 호출마다 한 번
ROUTER_IN, ROUTER_OUT = 3_000, 100          # ⚑ Haiku 라우터

MIXES = {
    "전부 Opus 5.5":                  {"A": {"opus": 1},   "B": {"opus": 1},                "C": {"opus": 1}},
    "Sonnet 위주(긴 작성 절반만 Opus)": {"A": {"sonnet": 1}, "B": {"sonnet": 1},              "C": {"sonnet": 0.5, "opus": 0.5}},
    "Haiku 라우팅(어려운 것만 Opus)":   {"A": {"haiku": 1},  "B": {"haiku": 0.5, "opus": 0.5}, "C": {"opus": 1}},
}
SONNET = "Sonnet 위주(긴 작성 절반만 Opus)"
CACHE_HITS = [0.5, 0.8, 0.9, "inc"]   # "inc" = 호출마다 새로 붙은 토큰만 쓰는 모양(녹화와 같은 모양)

# ===========================================================================
# 3. 인프라 가정 ⚑
# ===========================================================================
SBX_VCPU, SBX_MEM_GB, SBX_CPU_UTIL = 2, 4, 0.10
SBX_TAIL_MIN, SBX_BOOT_MIN = 2.0, 0.25
FN_MEM_GB, FN_CONCURRENCY = 2, 4
FN_CPU_S_PER_CALL, FN_CPU_S_PER_TURN = 0.08, 0.4
SERVER_READ_MB_PER_TURN = 0.2
DAYS_PER_MONTH = 22

# 공간 크기 ⚑ (MB) — 낮음 · 중간 · 높음
SPACE_SIZES = {
    "낮음": dict(project=50,   team=100,  agent=20,  dm=10,  shared=10,  base=500),
    "중간": dict(project=200,  team=500,  agent=100, dm=50,  shared=50,  base=1000),
    "높음": dict(project=1024, team=2048, agent=500, dm=200, shared=200, base=1500),
}
# base = 기본 이미지(OS · Claude Code · 문서 도구)가 스냅숏에 드는 몫. Vercel 이 이미지 층을 스냅숏 크기에 넣는지 · 압축 · 중복 제거는 찾지 못함
NEW_SEAT_SHARE = 0.25   # ⚑ 한 달에 새로 뜨는 샌드박스 비율(새 사건 · 새 DM · 30일 만료 뒤 다시 받기)
GROWTH = 0.10           # ⚑ 공간마다 한 달에 바뀌거나 새로 붙는 몫(모든 사본이 다시 받는다)

PLATFORM_FIXED = {
    "Vercel Pro 기본료 + 개발 좌석 2": 60.0,
    "Supabase Pro 기본료": 25.0,
    "Supabase 컴퓨트 Medium − 크레딧": 50.0,
}
N_ORGS = 20   # ⚑ 플랫폼 고정비를 나누는 조직 수

# 조직 구조 ⚑ — 팀마다 에이전트 2명(자문 + 후속), 프로젝트마다 한 팀의 에이전트 2명, 변호사마다 DM 2개
SCENARIOS = {
    "작음": dict(lawyers=3,  agents=2,  projects=10,  turns_per_day=40,   teams=1),
    "중간": dict(lawyers=15, agents=6,  projects=60,  turns_per_day=300,  teams=3),
    "큼":   dict(lawyers=60, agents=20, projects=300, turns_per_day=2000, teams=10),
}
AGENTS_PER_PROJECT = 2
DM_PER_LAWYER = 2

# ===========================================================================
# 모델 값
# ===========================================================================
def _price(model, ctx):
    return PRICES["haiku_long"] if model == "haiku" and ctx > 100_000 else PRICES[model]

def turn_model_cost(t, model, hit, batch=False, ctx_scale=1.0):
    n, total, prev = t["calls"], 0.0, None
    for k in range(n):
        ctx = (t["ctx0"] + (t["ctx1"] - t["ctx0"]) * (k / max(1, n - 1))) * ctx_scale
        p = _price(model, ctx)
        if hit == "inc":
            read = ctx * (1 - COLD_FIRST) if prev is None else prev
            write, unc = ctx - read, 0.0
            prev = ctx
        else:
            read, write, unc = ctx * hit, ctx * (1 - hit) * 0.9, ctx * (1 - hit) * 0.1
        total += (read * p["r"] + write * p["w"] + unc * p["i"] + t["out_per_call"] * p["o"]) / 1e6
    total *= BATCH_DISCOUNT if batch else 1
    total += n * (CLASSIFIER_IN * PRICES["haiku"]["i"] + CLASSIFIER_OUT * PRICES["haiku"]["o"]) / 1e6
    return total

def turn_tokens(t):
    n = t["calls"]
    return sum(t["ctx0"] + (t["ctx1"] - t["ctx0"]) * (k / max(1, n - 1)) for k in range(n)), n * t["out_per_call"]

def effective_hit(t):
    n, prev, r, w = t["calls"], None, 0.0, 0.0
    for k in range(n):
        ctx = t["ctx0"] + (t["ctx1"] - t["ctx0"]) * (k / max(1, n - 1))
        read = ctx * (1 - COLD_FIRST) if prev is None else prev
        r += read; w += ctx - read; prev = ctx
    return r / (r + w)

def model_cost_per_turn(mix_name, hit, batch_share=0.0, ctx_scale=1.0):
    mix, c = MIXES[mix_name], 0.0
    for key, t in TURN_TYPES.items():
        for model, w in mix[key].items():
            normal = turn_model_cost(t, model, hit, False, ctx_scale)
            batched = turn_model_cost(t, model, hit, True, ctx_scale)
            c += t["share"] * w * ((1 - batch_share) * normal + batch_share * batched)
    if "haiku" in mix["A"]:
        c += (ROUTER_IN * PRICES["haiku"]["i"] + ROUTER_OUT * PRICES["haiku"]["o"]) / 1e6
    return c

def cost_share_by_type(mix_name, hit):
    mix, parts = MIXES[mix_name], {}
    for key, t in TURN_TYPES.items():
        parts[key] = t["share"] * sum(w * turn_model_cost(t, m, hit) for m, w in mix[key].items())
    tot = sum(parts.values())
    return {k: v / tot for k, v in parts.items()}

# ===========================================================================
# 인프라 값(차례당)
# ===========================================================================
def sandbox_cost_per_turn(tail_min=SBX_TAIL_MIN):
    c = 0.0
    for t in TURN_TYPES.values():
        wall_h = max((t["active_min"] + tail_min + SBX_BOOT_MIN) / 60, 1 / 60)
        c += t["share"] * (SBX_VCPU * SBX_CPU_UTIL * wall_h * SBX_CPU_PER_H * REGION_MULT
                           + SBX_MEM_GB * wall_h * SBX_MEM_PER_GBH * REGION_MULT
                           + t["upload_mb"] / 1024 * SBX_EGRESS_GB + SBX_CREATE_PER)
    return c

def function_cost_per_turn():
    c = 0.0
    for t in TURN_TYPES.values():
        c += t["share"] * (FN_MEM_GB * t["active_min"] / 60 * FN_MEM_PER_GBH / FN_CONCURRENCY * REGION_MULT
                           + (t["calls"] * FN_CPU_S_PER_CALL + FN_CPU_S_PER_TURN) / 3600 * FN_CPU_PER_H * REGION_MULT
                           + (t["calls"] + 3) * FN_INVOKE_PER)
    return c

def server_read_per_turn():
    return SERVER_READ_MB_PER_TURN / 1024 * SB_EGRESS_GB

# ===========================================================================
# 공간 사본(코디네이터 지시의 배수)
# ===========================================================================
def layout(s):
    a, p, teams, law = s["agents"], s["projects"], s["teams"], s["lawyers"]
    agents_per_team = a / teams
    projects_per_agent = p * AGENTS_PER_PROJECT / a
    dms = law * DM_PER_LAWYER
    seats_project = p * AGENTS_PER_PROJECT
    seats_team = teams * agents_per_team          # 팀 채널에서 그 팀 에이전트마다 자리 하나
    seats = seats_project + seats_team + dms
    copies = {
        # 프로젝트 공간: 그 프로젝트의 에이전트 수만큼
        "project": seats_project,
        # 팀 공간: (팀 에이전트 수 × 그들이 일하는 프로젝트 수 + 팀 채널 자리) × 팀 수
        "team": teams * (agents_per_team * projects_per_agent + agents_per_team),
        # 에이전트 공간: 그 에이전트가 일하는 자리 수(프로젝트 + 팀 채널 + DM)
        "agent": seats,
        "dm": dms,
        # 공유받은 파일: 자리마다 하나
        "shared": seats,
        "base": seats,
    }
    originals = {"project": p, "team": teams, "agent": a, "dm": dms, "shared": 0, "base": 0}
    return dict(seats=seats, seats_project=seats_project, seats_team=seats_team, dms=dms,
                agents_per_team=agents_per_team, projects_per_agent=projects_per_agent,
                copies=copies, originals=originals)

def space_costs(s, sizes, drive_mode=False, cached_egress=False):
    """스냅숏 · 첫 받기와 다시 받기 egress · 원본 저장의 월 값.
    drive_mode: 프로젝트 · 팀 공간을 Vercel Drive 하나에 두고 샌드박스가 마운트한다(사본 1, 스냅숏에서 빠진다)."""
    L = layout(s)
    egr_rate = SB_EGRESS_CACHED_GB if cached_egress else SB_EGRESS_GB
    snap_gb = egress_gb = orig_gb = drive_gb = 0.0
    for k, mb in sizes.items():
        gb = mb / 1024
        copies = L["copies"][k]
        if drive_mode and k in ("project", "team"):
            drive_gb += L["originals"][k] * gb
            egress_gb += L["originals"][k] * gb * GROWTH      # Drive 하나만 따라간다
            continue
        snap_gb += copies * gb
        if k != "base":
            egress_gb += copies * gb * (NEW_SEAT_SHARE + GROWTH)
        orig_gb += L["originals"][k] * gb
    return dict(layout=L, snapshot_gb=snap_gb, egress_gb=egress_gb, originals_gb=orig_gb, drive_gb=drive_gb,
                snapshot=snap_gb * SBX_SNAPSHOT_GBM, egress=egress_gb * egr_rate,
                storage=orig_gb * SB_STORAGE_GBM, drive=drive_gb * DRIVE_GBM)

# ===========================================================================
# 시나리오
# ===========================================================================
def scenario(sname, mix_name, hit, size="중간", batch_share=0.0, tail_min=SBX_TAIL_MIN, ctx_scale=1.0,
             drive_mode=False, cached_egress=False):
    s = SCENARIOS[sname]
    turns = s["turns_per_day"] * DAYS_PER_MONTH
    m = model_cost_per_turn(mix_name, hit, batch_share, ctx_scale) * turns
    sbx = sandbox_cost_per_turn(tail_min) * turns
    fn = function_cost_per_turn() * turns
    srv = server_read_per_turn() * turns
    sp = space_costs(s, SPACE_SIZES[size], drive_mode, cached_egress)
    space = sp["snapshot"] + sp["egress"] + sp["storage"] + sp["drive"]
    total = m + sbx + fn + srv + space
    return dict(scenario=sname, mix=mix_name, hit=hit, size=size, turns=turns, model=m, sandbox=sbx, functions=fn,
                server_read=srv, space=space, space_detail=sp, total=total, per_turn=total / turns,
                per_agent=total / s["agents"], per_lawyer=total / s["lawyers"], model_share=m / total,
                space_share=space / total)

def platform_fixed():
    return sum(PLATFORM_FIXED.values())

def threshold(sname, mix_name, hit, target):
    """공간 크기(중간 크기의 배율)를 키워 공간 몫이 target 에 이르는 배율과 그때 샌드박스 하나의 디스크(GB)."""
    s = SCENARIOS[sname]
    lo, hi = 0.0, 2000.0
    for _ in range(60):
        mid = (lo + hi) / 2
        sizes = {k: v * mid for k, v in SPACE_SIZES["중간"].items()}
        sizes["base"] = SPACE_SIZES["중간"]["base"]
        sp = space_costs(s, sizes)
        rest = scenario(sname, mix_name, hit)["total"] - scenario(sname, mix_name, hit)["space"]
        space = sp["snapshot"] + sp["egress"] + sp["storage"]
        if space / (space + rest) < target:
            lo = mid
        else:
            hi = mid
    sizes = {k: v * lo for k, v in SPACE_SIZES["중간"].items()}
    L = layout(s)
    per_seat_gb = (sizes["project"] + sizes["team"] + sizes["agent"] + sizes["shared"]) / 1024 + SPACE_SIZES["중간"]["base"] / 1024
    return dict(mult=lo, project_gb=sizes["project"] / 1024, team_gb=sizes["team"] / 1024, per_project_seat_gb=per_seat_gb)

def per_gb_month(copies, new_share=NEW_SEAT_SHARE, growth=GROWTH):
    """원본 1GB 가 사본 copies 개로 퍼질 때의 월 값."""
    return SB_STORAGE_GBM + copies * (SBX_SNAPSHOT_GBM + (new_share + growth) * SB_EGRESS_GB)

# ===========================================================================
# 과금 ⚑ ($1 = ₩1,400 가정)
# ===========================================================================
KRW = 1400
REF_HIT = 0.8      # 고객 단가표는 80% 적중 기준 원가로 짓는다. 실제 적중이 높으면 마진이 오른다
CREDIT_MULT = 3.0  # 표준 단가 = 기준 원가 × 3

OUTCOME_DEFS = {"자문 1건": dict(price=60, turns={"A": 4, "B": 3, "C": 0.5}),
                "계약서 1부": dict(price=90, turns={"A": 3, "B": 2, "C": 1.5})}
OUTCOME_SPLIT = {"자문 1건": 0.6, "계약서 1부": 0.4}
BILLABLE_SHARE = 0.7

def outcomes(sname):
    s = SCENARIOS[sname]
    turns = s["turns_per_day"] * DAYS_PER_MONTH * BILLABLE_SHARE
    tpo = sum(OUTCOME_SPLIT[k] * sum(v["turns"].values()) for k, v in OUTCOME_DEFS.items())
    n = turns / tpo
    return sum(OUTCOME_SPLIT[k] * n * v["price"] for k, v in OUTCOME_DEFS.items()), n

def outcome_unit_cost(name, mix_name, hit):
    mix = MIXES[mix_name]
    return sum(cnt * sum(w * turn_model_cost(TURN_TYPES[k], m, hit) for m, w in mix[k].items())
               for k, cnt in OUTCOME_DEFS[name]["turns"].items())

def pricing_models(sname, mix_name, hit):
    s = SCENARIOS[sname]
    actual = scenario(sname, mix_name, hit)
    ref = scenario(sname, mix_name, REF_HIT)
    cost = actual["total"] + platform_fixed() / N_ORGS
    usage_retail = ref["total"] * CREDIT_MULT
    rev_out, n_out = outcomes(sname)
    models = {
        "1 에이전트 좌석 $400": 400 * s["agents"],
        "2 변호사 $40 + 에이전트 $250": 40 * s["lawyers"] + 250 * s["agents"],
        "3 사용량 크레딧(기준 원가 × 3)": usage_retail,
        "4 변호사 $150(크레딧 $100 포함) + 초과 크레딧": 150 * s["lawyers"] + max(0.0, usage_retail - 100 * s["lawyers"]),
        "5 결과 과금(자문 $60 · 계약서 $90)": rev_out,
        "추천: 기본 $200 + 변호사 $150(크레딧 $100) + 초과 크레딧 + 큰 문서 결과가": 200 + 150 * s["lawyers"] + max(0.0, usage_retail - 100 * s["lawyers"]),
    }
    return [dict(scenario=sname, pricing=k, revenue=v, cost=cost, margin=(v - cost) / v) for k, v in models.items()], n_out

# ===========================================================================
def f(x, d=0):
    return f"{x:,.{d}f}"

def hitlabel(h):
    return "증분" if h == "inc" else f"{h:.0%}"

def main():
    if "--json" in sys.argv:
        out = {"scenarios": [scenario(sn, mn, h) for sn in SCENARIOS for mn in MIXES for h in CACHE_HITS]}
        json.dump(out, sys.stdout, ensure_ascii=False, indent=1, default=str)
        return
    print("## 차례 유형별 모델 값($/차례)\n")
    print("| 유형 | 비율 | 호출 | 입력 합 | 출력 | 증분 적중 | Opus 80% | Opus 증분 | Sonnet 80% | Sonnet 증분 | Haiku 증분 | Fable 증분 | Opus 50% |")
    print("|---|---|---|---|---|---|---|---|---|---|---|---|---|")
    for k, t in TURN_TYPES.items():
        i, o = turn_tokens(t)
        print(f"| {k} {t['name']} | {t['share']:.0%} | {t['calls']} | {f(i)} | {f(o)} | {effective_hit(t):.0%} | "
              f"{turn_model_cost(t,'opus',0.8):.3f} | {turn_model_cost(t,'opus','inc'):.3f} | {turn_model_cost(t,'sonnet',0.8):.3f} | "
              f"{turn_model_cost(t,'sonnet','inc'):.3f} | {turn_model_cost(t,'haiku','inc'):.4f} | {turn_model_cost(t,'fable','inc'):.3f} | {turn_model_cost(t,'opus',0.5):.3f} |")
    i, o = turn_tokens(DEMO)
    print(f"\n시연(녹화 맞춤): 입력 {f(i)} · 출력 {f(o)} → Haiku 증분 ${turn_model_cost(DEMO,'haiku','inc'):.4f} · Opus 증분 ${turn_model_cost(DEMO,'opus','inc'):.4f}")
    print(f"차례당 인프라: 샌드박스 ${sandbox_cost_per_turn():.4f} · 함수 ${function_cost_per_turn():.5f} · 서버 읽기 ${server_read_per_turn():.5f}")
    for mn in MIXES:
        cs = cost_share_by_type(mn, 0.8)
        print(f"- 모델 값의 유형별 몫({mn}, 80%): " + " · ".join(f"{k} {v:.0%}" for k, v in cs.items()))

    print("\n## 공간 사본(중간 크기)\n")
    print("| 시나리오 | 자리(샌드박스) | 프로젝트 사본 | 팀 사본(팀당) | 에이전트 사본(에이전트당) | DM | 스냅숏 GB | egress GB/월 | 원본 GB |")
    print("|---|---|---|---|---|---|---|---|---|")
    for sn, s in SCENARIOS.items():
        for size in SPACE_SIZES:
            sp = space_costs(s, SPACE_SIZES[size]); L = sp["layout"]; c = L["copies"]
            print(f"| {sn} · {size} | {f(L['seats'])} | {f(c['project'])} | {f(c['team'])} ({f(c['team']/s['teams'])}) | {f(c['agent'])} ({f(c['agent']/s['agents'])}) | {f(c['dm'])} | "
                  f"{f(sp['snapshot_gb'])} | {f(sp['egress_gb'])} | {f(sp['originals_gb'])} |")

    print("\n## 시나리오별 월 원가(플랫폼 고정비 제외, 공간 중간)\n")
    print("| 시나리오 | 섞음 | 캐시 | 차례/월 | 모델 | 샌드박스 실행 | 함수 | 공간(스냅숏+egress+원본) | 조직 월 원가 | 차례당 | 에이전트당 | 변호사당 | 모델 몫 |")
    print("|---|---|---|---|---|---|---|---|---|---|---|---|---|")
    for sn in SCENARIOS:
        for mn in MIXES:
            for h in CACHE_HITS:
                c = scenario(sn, mn, h)
                print(f"| {sn} | {mn} | {hitlabel(h)} | {f(c['turns'])} | {f(c['model'])} | {f(c['sandbox'],1)} | {f(c['functions'],1)} | {f(c['space'],1)} | "
                      f"{f(c['total'])} | {c['per_turn']:.2f} | {f(c['per_agent'])} | {f(c['per_lawyer'])} | {c['model_share']:.1%} |")

    print("\n## 공간 크기 민감도(Sonnet 위주 · 증분 캐시)\n")
    print("| 시나리오 | 크기 | 스냅숏 $ | egress $ | 원본 $ | 공간 합 $ | 조직 원가 $ | 공간 몫 | Drive 로 마운트하면 공간 $ |")
    print("|---|---|---|---|---|---|---|---|---|")
    for sn in SCENARIOS:
        for size in SPACE_SIZES:
            c = scenario(sn, SONNET, "inc", size); d = c["space_detail"]
            dm = scenario(sn, SONNET, "inc", size, drive_mode=True)
            print(f"| {sn} | {size} | {f(d['snapshot'],1)} | {f(d['egress'],1)} | {f(d['storage'],1)} | {f(c['space'],1)} | {f(c['total'])} | {c['space_share']:.1%} | {f(dm['space'],1)} |")
    print("\n원본 1GB 가 사본 N 개로 퍼질 때의 월 값: " + " · ".join(f"N={n}: ${per_gb_month(n):.2f}" for n in [1, 2, 10, 42, 62, 100]))
    print("\n공간 몫의 문턱(중간 크기를 몇 배로 키우면 공간이 원가의 5% · 10% · 25% 가 되나):")
    for sn in SCENARIOS:
        for tgt in [0.05, 0.10, 0.25]:
            for h in [0.8, "inc"]:
                r = threshold(sn, SONNET, h, tgt)
                print(f"- {sn} · {tgt:.0%} · 캐시 {hitlabel(h)}: ×{r['mult']:.0f} → 프로젝트 {r['project_gb']:.1f}GB · 팀 {r['team_gb']:.1f}GB · 프로젝트 자리 하나의 디스크 {r['per_project_seat_gb']:.1f}GB")

    print(f"\n## 과금 모델별 마진(플랫폼 고정비 ${platform_fixed():.0f} 를 조직 {N_ORGS} 곳이 나눈다, 표준 단가는 80% 적중 기준 원가 × {CREDIT_MULT:g})\n")
    for mn in MIXES:
        for h in [0.8, "inc"]:
            print(f"\n### {mn} · 실제 캐시 {hitlabel(h)}\n")
            print("| 시나리오 | 과금 | 월 매출 $ | 월 원가 $ | 총마진 |")
            print("|---|---|---|---|---|")
            for sn in SCENARIOS:
                rows, n = pricing_models(sn, mn, h)
                for r in rows:
                    print(f"| {sn} | {r['pricing']} | {f(r['revenue'])} | {f(r['cost'])} | {r['margin']:.0%} |")
    for sn in SCENARIOS:
        print(f"- 결과 수 {sn}: {outcomes(sn)[1]:,.0f}건/월")
    for name in OUTCOME_DEFS:
        for mn in MIXES:
            print(f"- {name} 원가({mn}): 80% ${outcome_unit_cost(name, mn, 0.8):.2f} · 증분 ${outcome_unit_cost(name, mn, 'inc'):.2f}")

    print("\n## 손잡이(중간 · Sonnet 위주 · 캐시 80% · 공간 중간, 월 원가 $)\n")
    base = scenario("중간", SONNET, 0.8)["total"]
    knobs = [
        ("전부 Opus 였다면", scenario("중간", "전부 Opus 5.5", 0.8)["total"]),
        ("Haiku 라우팅", scenario("중간", "Haiku 라우팅(어려운 것만 Opus)", 0.8)["total"]),
        ("캐시 50%", scenario("중간", SONNET, 0.5)["total"]),
        ("캐시 90%", scenario("중간", SONNET, 0.9)["total"]),
        ("캐시 증분(실측 모양)", scenario("중간", SONNET, "inc")["total"]),
        ("배치: 차례의 20% 를 배치로", scenario("중간", SONNET, 0.8, batch_share=0.2)["total"]),
        ("샌드박스 꼬리 2분 → 0.5분", scenario("중간", SONNET, 0.8, tail_min=0.5)["total"]),
        ("샌드박스 꼬리 2분 → 10분", scenario("중간", SONNET, 0.8, tail_min=10)["total"]),
        ("서버 조합으로 문맥 −20%", scenario("중간", SONNET, 0.8, ctx_scale=0.8)["total"]),
        ("공간 높음", scenario("중간", SONNET, 0.8, "높음")["total"]),
        ("공간 높음 + 프로젝트 · 팀 공간을 Drive 마운트", scenario("중간", SONNET, 0.8, "높음", drive_mode=True)["total"]),
        ("공간 높음 + Storage 캐시 egress($0.03)", scenario("중간", SONNET, 0.8, "높음", cached_egress=True)["total"]),
    ]
    print("| 손잡이 | 월 원가 $ | 기준과 차이 | % |\n|---|---|---|---|")
    print(f"| 기준 | {f(base)} | 0 | 0% |")
    for k, v in knobs:
        print(f"| {k} | {f(v)} | {v-base:+,.0f} | {(v-base)/base:+.1%} |")

if __name__ == "__main__":
    main()
