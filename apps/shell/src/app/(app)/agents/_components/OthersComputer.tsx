import { Alert, AlertDescription, AlertTitle } from "@os-playground/ui/components/alert";
import { Badge } from "@os-playground/ui/components/badge";

/**
 * 다른 사람의 환경을 쓰는 고용한 에이전트의 컴퓨터 줄(2026-11-19). 창구가 환경의 이름과 옛 설정인지만 주므로(`kind: "others"`) 그 둘만 세운다.
 *
 * ⚠ 선택기는 세우지 않는다. 값이 내 목록에 없으면 선택기가 기본 환경을 골라 고용한 에이전트의 환경을 바꾸려 한다.
 * ⚠ 「새 설정으로 재시작」도 세우지 않는다. 다시 띄우기는 환경의 주인만 한다(창구 403).
 */
export function OthersComputer({ name, stale }: {
    /** 환경의 이름 */
    readonly name: string;
    /** 떠 있는 컴퓨터가 바뀌기 전 설정인가 */
    readonly stale: boolean;
})
{
    return (
        <div role="group" aria-label="컴퓨터" className="flex flex-col gap-2 rounded-md bg-muted/40 p-3 text-[length:var(--ui-text-sm)]">
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">환경</span>
                <span>{name}</span>
                <Badge variant="outline">다른 사람의 환경</Badge>
            </div>
            <p className="text-muted-foreground">설정과 컴퓨터는 환경을 만든 사람만 볼 수 있어요.</p>
            {stale
                ? (
                    <Alert>
                        <AlertTitle>환경의 설정이 바뀌었어요</AlertTitle>
                        <AlertDescription>이 컴퓨터는 바뀌기 전 설정으로 떠 있어요. 환경을 만든 사람이 다시 띄울 수 있어요.</AlertDescription>
                    </Alert>
                )
                : null}
        </div>
    );
}
