import { Skeleton } from "@os-playground/ui/components/skeleton";
import { cn } from "@os-playground/ui/lib/utils";

export interface UploadDropzoneSkeletonProps
{
    readonly className?: string;
}

/** 드롭존이 오기 전의 영역. context 없이 선다 */
export function UploadDropzoneSkeleton({ className }: UploadDropzoneSkeletonProps)
{
    return (
        <Skeleton
            data-slot="upload-dropzone-skeleton"
            className={cn("h-40 w-full", className)}
            style={{ borderRadius: "var(--surface-radius)" }}
        />
    );
}
