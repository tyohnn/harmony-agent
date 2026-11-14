/**
 * 입력칸에서 선택하는 것들의 목록. 모델 · 노력 · 권한 방식이다. 창의 메뉴와 커널의 SDK 옵션이 같은 목록을 읽는다.
 *
 * ⚠ **이름과 턴은 실물 클로드 코드 앱의 메뉴를 따른다**(사용자의 화면 사진, 2026-11-04). 모델 넷은 맨 위에 서고 나머지는
 *    「더 많은 모델」 아래에 선다. 노력의 「중간」이 추천이고 「최대」는 사용량이 3.5배를 넘는다고 알린다.
 * ⚠ 권한 방식의 한국어 이름은 화면 사진에서 「자동」 하나만 확인했다. 나머지 넷은 추측이다(`docs/findings.md`).
 * ⚠ 모델의 문맥 창은 문맥 고리(입력칸 옆의 원)가 쓴다.
 */
export interface ModelChoice
{
    readonly key: string;
    readonly label: string;
    /** Anthropic 에 바로 갈 때의 이름 */
    readonly id: string;
    /** AI Gateway 를 지날 때의 이름 */
    readonly gatewayId: string;
    readonly contextWindow: number;
    /** 맨 위 넷이면 참. 나머지는 「더 많은 모델」 아래에 선다 */
    readonly primary: boolean;
    /** 내려가는 날(`YYYY-MM-DD`). 알려진 것만 적는다. 에이전트 구성의 모델 메뉴가 「11월 30일에 내려가요」로 알린다 */
    readonly retires?: string;
}

const MILLION = 1_000_000;

export const MODELS: ReadonlyArray<ModelChoice> = [
    { key: "opus-5.5", label: "Opus 5.5", id: "claude-opus-5-5", gatewayId: "anthropic/claude-opus-5.5", contextWindow: MILLION, primary: true },
    { key: "fable-5.1", label: "Fable 5.1", id: "claude-fable-5-1", gatewayId: "anthropic/claude-fable-5.1", contextWindow: MILLION, primary: true },
    { key: "sonnet-5.5", label: "Sonnet 5.5", id: "claude-sonnet-5-5", gatewayId: "anthropic/claude-sonnet-5.5", contextWindow: MILLION, primary: true },
    { key: "haiku-5.5", label: "Haiku 5.5", id: "claude-haiku-5-5", gatewayId: "anthropic/claude-haiku-5.5", contextWindow: MILLION, primary: true },
    { key: "opus-5", label: "Opus 5", id: "claude-opus-5", gatewayId: "anthropic/claude-opus-5", contextWindow: MILLION, primary: false },
    { key: "sonnet-5", label: "Sonnet 5", id: "claude-sonnet-5", gatewayId: "anthropic/claude-sonnet-5", contextWindow: MILLION, primary: false },
    { key: "opus-4.8", label: "Opus 4.8", id: "claude-opus-4-8", gatewayId: "anthropic/claude-opus-4.8", contextWindow: MILLION, primary: false },
    { key: "haiku-4.5", label: "Haiku 4.5", id: "claude-haiku-4-5", gatewayId: "anthropic/claude-haiku-4.5", contextWindow: 200_000, primary: false },
];

export const DEFAULT_MODEL = "opus-5.5";

export interface EffortChoice
{
    readonly key: "low" | "medium" | "high" | "xhigh" | "max";
    readonly label: string;
    readonly note?: string;
}

export const EFFORTS: ReadonlyArray<EffortChoice> = [
    { key: "low", label: "낮음" },
    { key: "medium", label: "중간", note: "추천" },
    { key: "high", label: "높음" },
    { key: "xhigh", label: "엑스트라" },
    { key: "max", label: "최대", note: "3.5× 이상 사용량" },
];

export const DEFAULT_EFFORT: EffortChoice["key"] = "medium";

export interface ModeChoice
{
    readonly key: "default" | "acceptEdits" | "plan" | "auto" | "bypassPermissions";
    readonly label: string;
    readonly description: string;
}

export const MODES: ReadonlyArray<ModeChoice> = [
    { key: "auto", label: "자동", description: "위험하지 않은 일은 묻지 않고, 판단이 서지 않을 때만 물어요" },
    { key: "default", label: "승인 요청", description: "파일을 고치거나 명령을 실행하기 전에 물어요" },
    { key: "acceptEdits", label: "편집 자동 수락", description: "파일을 고치는 일은 묻지 않고, 명령은 물어요" },
    { key: "plan", label: "계획", description: "고치지 않고 계획만 세워요" },
    { key: "bypassPermissions", label: "모든 권한 허용", description: "아무것도 묻지 않아요. 믿을 수 있는 폴더에서만 쓰세요" },
];

export const DEFAULT_MODE: ModeChoice["key"] = "auto";

export const modelOf = (key: string | undefined): ModelChoice =>
    MODELS.find((model) => model.key === key) ?? MODELS.find((model) => model.key === DEFAULT_MODEL) ?? MODELS[0]!;

/** SDK 가 알려 준 모델 이름(`claude-opus-5-5` 나 `anthropic/claude-opus-5.5`)으로 목록의 모델을 찾는다 */
export const modelById = (id: string | undefined): ModelChoice | undefined =>
    MODELS.find((model) => model.id === id || model.gatewayId === id);

export const effortOf = (key: string | undefined): EffortChoice => EFFORTS.find((effort) => effort.key === key) ?? EFFORTS[1]!;

export const modeOf = (key: string | undefined): ModeChoice => MODES.find((mode) => mode.key === key) ?? MODES[0]!;

/** 내려가는 날을 알리는 한 줄(「11월 30일에 내려가요」). 날이 알려지지 않았으면 없다 */
export const retirementNote = (model: ModelChoice): string | undefined =>
{
    const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(model.retires ?? "");

    return match === null ? undefined : `${Number(match[1])}월 ${Number(match[2])}일에 내려가요`;
};
