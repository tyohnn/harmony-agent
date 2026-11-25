/**
 * 앱의 `e2e/ports.ts` 가 적은 포트를 읽는다. Playwright 가 띄우는 서버(창 · 본보기 앱 · 가짜 깃허브 · 가짜 브라우저 스트림 …)는 모두
 * 기본 포트(`Number(process.env.X ?? "3801")`) 하나와 그 포트에 더한 자리(`<기본> + 20`)로 적혀 있다.
 *
 * ⚠ pr:check 는 설정의 `e2e.apps[이름].ports` 가 모두 비어 있을 때만 그 앱의 e2e 를 시작한다(`e2e.mjs`). 이 목록이 ports.ts 와 어긋나면
 *    지난 실행이 남긴 서버를 Playwright 가 다시 쓴다(`reuseExistingServer`). 가짜 깃허브는 실행마다 새 앱 키를 받으므로, 남은 서버를 다시 쓰면
 *    창의 앱 JWT 를 거절해 저장소 목록이 빈다(2026-11-23). `ports.test.mjs` 가 둘을 견준다.
 */

const BASE = /\bconst\s+(\w+)\s*=\s*Number\(process\.env\.\w+\s*\?\?\s*"(\d+)"\)/gu;

/** 기본 포트들과 그 위에 더한 자리. 작은 것부터이고 겹치지 않는다 */
export const declaredPorts = (source) =>
{
    const bases = new Map([...source.matchAll(BASE)].map((match) => [match[1], Number(match[2])]));
    const ports = new Set(bases.values());

    for (const [name, base] of bases)
    {
        for (const match of source.matchAll(new RegExp(`\\b${name}\\s*\\+\\s*(\\d+)`, "gu")))
        {
            ports.add(base + Number(match[1]));
        }
    }

    return [...ports].sort((a, b) => a - b);
};
