import { Skeleton } from "@os-playground/ui/components/skeleton";
import { cn } from "@os-playground/ui/lib/utils";

export interface CollapsibleGroupSkeletonProps
{
    /** 펴 놓고 기다리는 경우에만 안쪽 줄을 그린다. 비우면 헤더 한 줄이다 */
    readonly rows?: number;
    readonly className?: string;
}

/**
 * 그룹이 오기 전의 영역. context 없이 선다.
 *
 * 기본이 헤더 한 줄인 것은 접힌 그룹이 차지하는 높이가 딱 그만큼이기 때문이다.
 * 펴 둔 상태를 기다릴 때만 rows 로 안쪽을 채운다.
 */
export function CollapsibleGroupSkeleton({ rows = 0, className }: CollapsibleGroupSkeletonProps)
{
    return (
        <div
            data-slot="collapsible-group-skeleton"
            aria-busy
            className={cn("flex flex-col gap-[var(--surface-gap)]", className)}
        >
            <div className="flex items-center gap-[var(--control-gap-sm)]">
                <Skeleton className="size-4 shrink-0 rounded-sm" />
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-5 w-10 rounded-full" />
            </div>
            {Array.from({ length: rows }, (_, index) => (
                <Skeleton key={index} className="h-10 w-full" />
            ))}
        </div>
    );
}
