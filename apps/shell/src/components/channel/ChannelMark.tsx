import { Hash, Lock } from "@os-playground/ui/icons";

/**
 * 채널 이름 앞의 공개 범위 표시. 공개는 #, 비공개는 🔒 다(12b).
 * 비공개만 스크린리더가 읽을 이름(「비공개」)을 갖고, 공개는 기본값이라 읽지 않는다.
 * 사이드바의 팀 · 채널 줄, 팀 둘러보기, 팀 · 프로젝트 채널 헤더가 함께 쓴다.
 */
export function ChannelMark({ visibility, className }: {
    readonly visibility: "public" | "private";
    readonly className?: string;
})
{
    return visibility === "private"
        ? <Lock className={className} aria-label="비공개" />
        : <Hash className={className} aria-hidden />;
}
