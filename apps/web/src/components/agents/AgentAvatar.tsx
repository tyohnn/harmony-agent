import { avatarSeed } from "@/lib/agentExplore";

/**
 * 에이전트의 얼굴. Grok 의 봇 마켓플레이스처럼 색 덩어리에 두 눈이 박힌 모양이다. 그림 파일 없이 이름에서 모양 셋 · 색 다섯 가운데 하나를 선택한다.
 *
 * ⚠ 색은 loam 의 차트 색(`--chart-1` … `--chart-5`)만 쓴다. 눈은 배경색이라 밝은 모드 · 어두운 모드 모두 덩어리 위에서 보인다.
 */
const SHAPES = [
    "M32 4C44 18 57 28 57 41C57 53 46 60 32 60C18 60 7 53 7 41C7 28 20 18 32 4Z",
    "M15 7H49C56 7 58 11 58 18V44C58 54 52 58 42 58H22C12 58 6 54 6 44V18C6 11 8 7 15 7Z",
    "M33 5C49 6 59 19 57 35C55 51 44 59 30 58C15 57 5 47 7 31C9 15 18 4 33 5Z",
] as const;

export function AgentAvatar({ name, size = 40 }: { readonly name: string; readonly size?: number })
{
    const seed = avatarSeed(name);
    const shape = SHAPES[seed % SHAPES.length] ?? SHAPES[0];
    const color = `var(--chart-${(Math.floor(seed / SHAPES.length) % 5) + 1})`;

    return (
        <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden className="shrink-0">
            <path d={shape} fill={color} />
            <ellipse cx="25" cy="38" rx="3.5" ry="6" fill="var(--background)" />
            <ellipse cx="39" cy="38" rx="3.5" ry="6" fill="var(--background)" />
        </svg>
    );
}
