#!/usr/bin/env python3
"""환경 프리셋(문서 · 개발 · 그래픽 · 영상)마다 차례 하나의 샌드박스 원가와 월 원가 예시.
다시 돌리기: python3 -I presets.py

단가는 vercel.com/docs/sandbox/pricing(Pro, iad1, 2026-11-06 확인). 가정은 ⚑.
메모리는 켜져 있는 벽시계 시간 전부(최소 1분), CPU 는 실제로 쓴 vCPU-시간만 센다.
"""
CPU_H, MEM_GBH, CREATE, SNAP_GBM = 0.128, 0.0212, 0.60 / 1e6, 0.08

TAIL_MIN, BOOT_MIN = 2.0, 0.25   # ⚑ 차례 뒤 멈추기까지 기다림 · 스냅숏에서 켜기
RENDER_EFF = 0.75                # ⚑ 렌더 중 vCPU 를 실제로 쓰는 비율(Remotion 은 동시성을 올리면 거의 다 쓴다)

# ⚑ 30초 숏폼(1080×1920, 30fps, 900프레임) 한 번 렌더에 드는 vCPU-분
#   가벼움 3: Apify 의 Remotion 렌더(30초 · 1080×1920 · 가벼운 템플릿 12.8초, 한 컨테이너)를 8 vCPU 로 보고 어림
#   기준  6: Remotion Lambda 비용 예시(1분 영상 $0.017 · 2048MB)를 arm64 GB-초 단가로 되돌리면 1분에 vCPU 약 12분 → 30초에 6분
#   무거움 15: 영상 클립을 끼우고 효과가 많은 경우(Remotion 문서: 끼운 영상이 병목). 기준의 2.5배로 둔다
RENDER_VCPU_MIN = {"가벼움": 3, "기준": 6, "무거움": 15}

PRESETS = {
    # active: 에이전트가 일하는 벽시계 분 · util: 그동안의 평균 CPU 사용률 · burst_vcpu_s: 따로 드는 계산(렌더 등)
    "문서":  dict(vcpu=2, mem=4,  active=2.7, util=0.10, burst_vcpu_s=0,  base_gb=1.5, model_cost=1.26,
                 note="A · B · C 섞음의 평균 차례(앞 보고의 실무 가정)"),
    "개발":  dict(vcpu=4, mem=8,  active=12,  util=0.25, burst_vcpu_s=0,  base_gb=4.0, model_cost=1.21,
                 note="설치 · 빌드 · 테스트가 끼는 차례"),
    "그래픽": dict(vcpu=4, mem=8,  active=3,   util=0.10, burst_vcpu_s=60, base_gb=2.5, model_cost=0.50,
                 note="카드뉴스 10장 × 장당 2 vCPU-초 × 3번 고침(Chromium 스크린숏)"),
    "영상":  dict(vcpu=8, mem=16, active=8,   util=0.10, renders=3, base_gb=5.0, model_cost=1.50,
                 note="Remotion 코드 쓰기 + 렌더 3번(초안 · 고침 둘)"),
}
MONTHLY = {"문서": 300, "개발": 200, "그래픽": 200, "영상": 100}   # ⚑ 배포 하나의 한 달 차례 예시

def turn_cost(p, render="기준", renders=None):
    burst_vcpu_s = p.get("burst_vcpu_s", 0)
    if "renders" in p:
        n = p["renders"] if renders is None else renders
        burst_vcpu_s = n * RENDER_VCPU_MIN[render] * 60
    render_wall_min = burst_vcpu_s / 60 / (p["vcpu"] * RENDER_EFF)
    wall_min = max(p["active"] + render_wall_min + TAIL_MIN + BOOT_MIN, 1)
    mem = p["mem"] * wall_min / 60 * MEM_GBH
    idle_cpu_h = p["vcpu"] * p["util"] * (p["active"] + TAIL_MIN + BOOT_MIN) / 60
    cpu = (idle_cpu_h + burst_vcpu_s / 3600) * CPU_H
    return dict(wall_min=wall_min, render_wall_min=render_wall_min, mem=mem, cpu=cpu, create=CREATE, total=mem + cpu + CREATE)

def main():
    print("## 프리셋별 차례 하나의 샌드박스 원가(영상은 렌더 기준값)\n")
    print("| 프리셋 | vCPU · GB | 벽시계 분 | 메모리 $ | CPU $ | 차례당 $ | 같은 차례 모델 값 $(가정) | 샌드박스 몫 | 기준 스냅숏 GB · 자리당 월 $ |")
    print("|---|---|---|---|---|---|---|---|---|")
    for name, p in PRESETS.items():
        c = turn_cost(p)
        share = c["total"] / (c["total"] + p["model_cost"])
        print(f"| {name} | {p['vcpu']} · {p['mem']} | {c['wall_min']:.1f} | {c['mem']:.4f} | {c['cpu']:.4f} | {c['total']:.4f} | {p['model_cost']:.2f} | {share:.1%} | {p['base_gb']} · {p['base_gb']*SNAP_GBM:.2f} |")
    print("\n## 영상 렌더 가정의 민감도(차례 하나)\n")
    print("| 30초 렌더 vCPU-분 | 렌더 1번 | 렌더 3번 | 렌더 5번 | 렌더 3번의 렌더 벽시계 분 |")
    print("|---|---|---|---|---|")
    for k, v in RENDER_VCPU_MIN.items():
        cs = [turn_cost(PRESETS["영상"], k, n)["total"] for n in (1, 3, 5)]
        print(f"| {k}({v}) | {cs[0]:.3f} | {cs[1]:.3f} | {cs[2]:.3f} | {turn_cost(PRESETS['영상'], k, 3)['render_wall_min']:.1f} |")
    print("\n## 배포 하나의 월 원가 예시(샌드박스만)\n")
    print("| 프리셋 | 월 차례 | 실행 $ | 자리 5개 스냅숏 $ | 합 $ | 같은 차례의 모델 값 $ |")
    print("|---|---|---|---|---|---|")
    for name, n in MONTHLY.items():
        p = PRESETS[name]
        run = turn_cost(p)["total"] * n
        snap = 5 * p["base_gb"] * SNAP_GBM
        print(f"| {name} | {n} | {run:.2f} | {snap:.2f} | {run+snap:.2f} | {p['model_cost']*n:,.0f} |")
    print("\n## 기준 스냅숏 하나를 환경마다 두는 값\n")
    for name, p in PRESETS.items():
        print(f"- {name}: {p['base_gb']}GB × ${SNAP_GBM} = ${p['base_gb']*SNAP_GBM:.2f}/월(만료 0 으로 두면 계속)")

if __name__ == "__main__":
    main()
