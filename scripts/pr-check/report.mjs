/**
 * pr:check 를 마친 뒤 사람이 한 장으로 읽는 보고서(`.pr-check/report.html`)를 그린다. 순수 함수 하나이고 파일을 읽지 않는다.
 *
 * 들어오는 것은 셋이다. 기계 점검의 결과(`.pr-check/result.json`), 리뷰어의 기록(`.pr-check/reviews/*.json`, `review.mjs`),
 * e2e 스크린숏(`shots.mjs`). 보고서는 맨 위에 한 줄 판정과 확인할 것을 세우고, 그 아래에 기계 점검 표 · 리뷰어 표 · 리뷰 지적 ·
 * e2e 를 차례로 둔다.
 *
 * 정하지 않은 △ 는 추천이 선택된 선택지 카드로 서고, 아티팩트로 열면 「Claude에게 보내기」 버튼이 선택한 것을 댓글로 보낸다
 * (`comments` 능력). 열지 못한 경우에는 버튼 대신 「대화에 적어 달라」는 안내가 선다.
 */

import { openFindings, REVIEWERS } from "./review.mjs";

const CHECK_LABEL = {
    typecheck: "타입 검사",
    lint: "린트",
    test: "테스트",
    build: "빌드",
    e2e: "e2e",
    "e2e 예외 목록": "e2e 예외 목록",
    "vercel build": "vercel build",
    "화면 문구": "화면 문구 스캔",
    아이콘: "아이콘",
    리허설: "마이그레이션 리허설",
};
const CHECK_ORDER = Object.keys(CHECK_LABEL);
const NOT_USED = /쓰지 않음/;

/** 결과 문자열을 HTML 의 글자로 바꾼다. 리뷰 내용과 파일 이름은 사람이 쓴 것이라 그대로 넣지 않는다 */
export const escapeHtml = (value) => String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;");

const badge = (tone, label) => `<span class="badge ${tone}">${escapeHtml(label)}</span>`;

const clock = (seconds) => (seconds === undefined ? "—" : seconds < 60 ? `${seconds}초` : `${Math.floor(seconds / 60)}분 ${seconds % 60}초`);

/** 클라우드 스레드는 UTC 로 실행되므로 보고서의 시각은 한국 시각으로 고정한다 */
const SEOUL = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const when = (iso) =>
{
    const date = new Date(iso);

    if (Number.isNaN(date.getTime()))
    {
        return "—";
    }

    const part = Object.fromEntries(SEOUL.formatToParts(date).map(({ type, value }) => [type, value]));

    return `${part.month}월 ${part.day}일 ${part.hour}:${part.minute}`;
};

/** 기계 점검 칸 하나의 배지다. 이 저장소가 켜지 않은 칸은 통과가 아니라 해당 없음으로 흐리게 선다 */
export const checkBadge = (check) =>
{
    if (check.state === "pass")
    {
        return NOT_USED.test(check.detail ?? "") ? ["muted", "해당 없음"] : ["ok", "통과"];
    }

    return { fail: ["bad", "실패"], foreign: ["warn", "남의 빨강"], skipped: ["warn", "못 돌림"] }[check.state] ?? ["warn", check.state];
};

/**
 * 리뷰어 하나의 처지다. 기록이 없거나 검토한 뒤 코드가 바뀌었으면 확인할 것이다
 *
 * @returns {{ tone: string, label: string, note: string, missing: boolean, stale: boolean, fixes: number, asks: number }}
 */
export const reviewerStatus = (review, fingerprint) =>
{
    if (review === undefined)
    {
        return { tone: "warn", label: "기록 없음", note: "리뷰어를 실행하고 npm run pr:review -- record 로 남겨 주세요.", missing: true, stale: false, fixes: 0, asks: 0 };
    }

    if (review.broken !== undefined)
    {
        return { tone: "warn", label: "기록이 깨짐", note: `${review.broken}. 리뷰어의 보고를 다시 남겨 주세요.`, missing: true, stale: false, fixes: 0, asks: 0 };
    }

    const stale = review.fingerprint !== fingerprint;
    const staleNote = stale ? " · 검토한 뒤 코드가 바뀌었어요. 바뀐 곳을 다시 보게 해 주세요." : "";

    if (review.notApplicable !== undefined)
    {
        return { tone: "muted", label: "해당 없음", note: `${review.notApplicable}${staleNote}`, missing: false, stale, fixes: 0, asks: 0 };
    }

    const open = openFindings(review);
    const fixes = open.filter((finding) => finding.mark === "✗").length;
    const asks = open.filter((finding) => finding.mark === "△").length;
    const done = review.findings.length - open.length;
    const note = `${when(review.recordedAt)} 에 기록${done > 0 ? ` · 처리 ${done}` : ""}${review.summary ? ` · ${review.summary}` : ""}${staleNote}`;

    if (fixes > 0)
    {
        return { tone: "bad", label: `고칠 것 ${fixes}`, note, missing: false, stale, fixes, asks };
    }

    return asks > 0
        ? { tone: "warn", label: `정할 것 ${asks}`, note, missing: false, stale, fixes, asks }
        : { tone: "ok", label: "지적 없음", note, missing: false, stale, fixes, asks };
};

/**
 * 맨 위의 한 줄 판정과 확인할 것이다. 실패한 칸이나 남은 ✗ 가 있으면 「고칠 것」, 정할 △ · 못 실행한 칸 · 기록 없는 리뷰어 ·
 * 낡은 리뷰가 있으면 「확인할 것」, 아니면 「모두 통과」다
 */
export const verdict = (checks, statuses) =>
{
    const failed = checks.filter((check) => check.state === "fail").map((check) => CHECK_LABEL[check.name] ?? check.name);
    const skipped = checks.filter((check) => check.state === "skipped").map((check) => CHECK_LABEL[check.name] ?? check.name);
    // 기준 브랜치에서도 빨간 칸이다. 이 PR 의 탓은 아니어도 고쳐지지 않은 빨강이라 통과로 치지 않는다
    const foreign = checks.filter((check) => check.state === "foreign").map((check) => CHECK_LABEL[check.name] ?? check.name);
    const fixes = statuses.reduce((sum, status) => sum + status.fixes, 0);
    const asks = statuses.reduce((sum, status) => sum + status.asks, 0);
    const missing = statuses.filter((status) => status.missing).length;
    const stale = statuses.filter((status) => status.stale).length;
    const alerts = [
        ...(failed.length > 0 ? [["bad", `실패한 점검 ${failed.length}개: ${failed.join(", ")}`]] : []),
        ...(fixes > 0 ? [["bad", `고칠 리뷰 지적 ${fixes}개`]] : []),
        ...(asks > 0 ? [["warn", `push 전에 정할 것 ${asks}개`]] : []),
        ...(skipped.length > 0 ? [["warn", `못 실행한 점검 ${skipped.length}개: ${skipped.join(", ")}`]] : []),
        ...(foreign.length > 0 ? [["warn", `남의 빨강 ${foreign.length}개: ${foreign.join(", ")}`]] : []),
        ...(missing > 0 ? [["warn", `기록이 없거나 깨진 리뷰어 ${missing}명`]] : []),
        ...(stale > 0 ? [["warn", `검토한 뒤 코드가 바뀐 리뷰 ${stale}개`]] : []),
    ];

    if (failed.length > 0 || fixes > 0)
    {
        return { tone: "bad", title: "고칠 것이 있어요", alerts };
    }

    return alerts.length > 0 ? { tone: "warn", title: "확인할 것이 있어요", alerts } : { tone: "ok", title: "모두 통과했어요", alerts };
};

const machineSection = (checks) =>
{
    const rows = [...checks]
        .sort((a, b) => CHECK_ORDER.indexOf(a.name) - CHECK_ORDER.indexOf(b.name))
        .map((check) =>
        {
            const [tone, label] = checkBadge(check);

            return `<tr><th scope="row">${escapeHtml(CHECK_LABEL[check.name] ?? check.name)}</th><td>${badge(tone, label)}</td><td class="num">${clock(check.seconds)}</td><td>${escapeHtml(check.detail)}</td></tr>`;
        });

    return `<section><h2>기계 점검</h2><table><thead><tr><th>점검</th><th>결과</th><th>걸린 시간</th><th>내용</th></tr></thead><tbody>${rows.join("")}</tbody></table></section>`;
};

const reviewerSection = (rows) => `<section><h2>리뷰어 점검</h2><table><thead><tr><th>리뷰어</th><th>결과</th><th>메모</th></tr></thead><tbody>${rows
    .map(({ key, status }) => `<tr><th scope="row">${escapeHtml(REVIEWERS[key].label)}<br><span class="dim">${escapeHtml(REVIEWERS[key].source)}</span></th><td>${badge(status.tone, status.label)}</td><td>${escapeHtml(status.note)}</td></tr>`)
    .join("")}</tbody></table></section>`;

const findingHead = (key, finding, done) =>
{
    // 처리한 지적은 다 된 말로 흐리게 세운다. 빨간 「고칠 것」이 처리한 목록에 남으면 아직 안 고친 것으로 읽힌다
    const [tone, label] = done ? ["muted", finding.mark === "✗" ? "수정" : "정함"] : finding.mark === "✗" ? ["bad", "고칠 것"] : ["warn", "정할 것"];

    return `<div class="item-head">${badge(tone, label)} <span class="dim">${escapeHtml(REVIEWERS[key].label)} ${finding.no}번</span> <code>${escapeHtml(finding.where)}</code></div>`
        + `<dl><dt>지적</dt><dd>${escapeHtml(finding.finding)}</dd>${finding.fix ? `<dt>고칠 방향</dt><dd>${escapeHtml(finding.fix)}</dd>` : ""}</dl>`;
};

const askCard = (key, finding) =>
{
    const name = `${key}-${finding.no}`;
    const options = finding.options.map((option, index) =>
    {
        const recommended = index === finding.recommended;

        return `<label class="option${recommended ? " recommended" : ""}"><input type="radio" name="${escapeHtml(name)}" value="${index}" data-label="${escapeHtml(option.label)}"${recommended ? " checked" : ""}>`
            + `<span><strong>${escapeHtml(option.label)}</strong>${recommended ? ` ${badge("ok", "추천")}` : ""}<br><span class="dim">${escapeHtml(option.consequence)}</span></span></label>`;
    });

    return `<article class="item" data-reviewer="${escapeHtml(key)}" data-no="${finding.no}" data-where="${escapeHtml(finding.where)}">${findingHead(key, finding, false)}`
        + `<fieldset><legend>${escapeHtml(finding.question)}</legend>${options.join("")}</fieldset>`
        + `${finding.why ? `<p class="why"><strong>추천 이유</strong> ${escapeHtml(finding.why)}</p>` : ""}</article>`;
};

/** 선택한 것을 댓글로 Claude 에게 보낸다. `comments` 능력이 없는 환경에서는 버튼을 숨기고 대화에 적어 달라고 한다 */
const SEND_SCRIPT = `<script>
(async () =>
{
    const button = document.getElementById("send");
    const status = document.getElementById("send-status");
    const say = (text) =>
    {
        status.textContent = text;
    };
    const comments = window.claude && window.claude.use ? await window.claude.use("comments") : null;
    const can = comments ? await comments.canSendToClaude().catch(() => "off") : "off";

    if (can !== "available")
    {
        say(can === "writers_only" ? "편집 권한이 있는 사람만 보낼 수 있어요. 선택한 것을 대화에 적어 주세요." : "이 화면에서는 보낼 수 없어요. 선택한 것을 대화에 적어 주세요.");
        return;
    }

    button.hidden = false;
    button.addEventListener("click", async () =>
    {
        const picks = [...document.querySelectorAll("article.item[data-no]")].flatMap((card) =>
        {
            const picked = card.querySelector("input[type=radio]:checked");

            return picked ? ["- " + card.dataset.reviewer + " " + card.dataset.no + " (" + card.dataset.where + "): " + picked.dataset.label] : [];
        });
        const note = document.getElementById("send-note").value.trim();
        const text = ["pr:check 보고서에서 선택한 것", ...picks, ...(note ? ["", "덧붙일 말: " + note] : [])].join("\\n");

        if (new TextEncoder().encode(text).length > 4000)
        {
            say("내용이 너무 길어요. 덧붙인 말을 줄여 주세요.");
            return;
        }

        button.disabled = true;
        say("보내는 중이에요.");

        try
        {
            await comments.sendToClaude({ anchor: await comments.anchorFor(button), text });
            say("보냈어요. Claude가 여기에 댓글로 답해요.");
        }
        catch (error)
        {
            button.disabled = false;
            say(error && error.code === "rate_limited" ? "잠시 뒤에 다시 보내 주세요." : "보내지 못했어요. 선택한 것을 대화에 적어 주세요.");
        }
    });
})();
</script>`;

const findingsSection = (rows) =>
{
    // 기록이 없거나 깨진 리뷰어는 지적이 없다
    const listed = rows.filter(({ review }) => Array.isArray(review?.findings));
    const open = listed.flatMap(({ key, review }) => openFindings(review).map((finding) => ({ key, finding })));
    const done = listed.flatMap(({ key, review }) => review.findings.filter((finding) => finding.resolution !== undefined).map((finding) => ({ key, finding })));

    if (open.length + done.length === 0)
    {
        return "";
    }

    const fixes = open.filter(({ finding }) => finding.mark === "✗").map(({ key, finding }) => `<article class="item">${findingHead(key, finding, false)}</article>`);
    const asks = open.filter(({ finding }) => finding.mark === "△").map(({ key, finding }) => askCard(key, finding));
    const send = asks.length === 0
        ? ""
        : `<div class="send"><label for="send-note">덧붙일 말</label><textarea id="send-note" maxlength="600" rows="2"></textarea>`
            + `<button id="send" type="button" hidden>Claude에게 보내기</button><p id="send-status" class="dim" role="status"></p></div>${SEND_SCRIPT}`;
    const doneList = done.length === 0
        ? ""
        : `<details><summary>처리한 것 ${done.length}</summary><div class="cards">${done
            .map(({ key, finding }) => `<article class="item done">${findingHead(key, finding, true)}<p class="resolution"><strong>처리</strong> ${escapeHtml(finding.resolution)}</p></article>`)
            .join("")}</div></details>`;

    return `<section><h2>리뷰 지적 <span class="dim">남은 것 ${open.length} · 처리한 것 ${done.length}</span></h2>`
        + `<div class="cards">${[...fixes, ...asks].join("")}</div>${send}${doneList}</section>`;
};

const e2eSection = (plans, shots) =>
{
    if (plans.length === 0 && shots.length === 0)
    {
        return "";
    }

    const short = (file) => file.split("/").pop().replace(/\.spec\.[jt]sx?$/, "");
    const planList = plans.map((plan) =>
    {
        const skipped = plan.skipped?.length > 0 ? `<li class="dim">건너뜀 ${plan.skipped.length}: ${escapeHtml(plan.skipped.map(short).join(", "))}</li>` : "";

        // 스펙의 이유가 앱의 이유와 같으면(앱 설정이 바뀌어 전부 실행됐다 등) 스펙 이름만 묶어 같은 말을 되풀이하지 않는다
        const same = plan.specs.filter((spec) => spec.why === plan.reason);
        const own = plan.specs.filter((spec) => spec.why !== plan.reason);
        const sameLine = same.length === 0 ? "" : `<li class="dim">${escapeHtml(same.map((spec) => short(spec.file)).join(", "))}</li>`;

        return `<li><strong>${escapeHtml(plan.name)}</strong>: ${plan.specs.length}/${plan.total} 스펙 · ${escapeHtml(plan.reason)}<ul>${sameLine}${own
            .map((spec) => `<li class="dim">${escapeHtml(short(spec.file))}: ${escapeHtml(spec.why)}</li>`)
            .join("")}${skipped}</ul></li>`;
    });
    const slides = shots.map((shot, index) =>
    {
        const previous = index === 0 ? "<span aria-hidden=\"true\">‹</span>" : `<a href="#shot-${index}" aria-label="이전 스크린숏">‹</a>`;
        const next = index === shots.length - 1 ? "<span aria-hidden=\"true\">›</span>" : `<a href="#shot-${index + 2}" aria-label="다음 스크린숏">›</a>`;

        return `<figure class="slide${shot.failed ? " failed" : ""}" id="shot-${index + 1}"><img loading="lazy" alt="${escapeHtml(shot.caption)}" src="${escapeHtml(shot.src)}">`
            + `<figcaption><span>${shot.failed ? `${badge("bad", "실패")} ` : ""}${escapeHtml(shot.caption)}</span><span class="pager">${previous} ${index + 1} / ${shots.length} ${next}</span></figcaption></figure>`;
    });
    const carousel = slides.length === 0 ? "" : `<div class="carousel" role="region" aria-label="e2e 스크린숏">${slides.join("")}</div>`;
    // 실패만 다시 실행된 앱은 Playwright 가 test-results 를 비우고 다시 실행된 검사만 찍으므로 앞서 통과한 검사의 사진이 없다
    const rerun = plans.filter((plan) => plan.onlyLastFailed === true).map((plan) => plan.name);
    const rerunNote = rerun.length === 0 ? ""
        : `<p class="dim" data-slot="rerun-note">실패만 다시 실행된 앱: ${escapeHtml(rerun.join(" · "))}. 통과한 검사를 건너뛰고 실패만 다시 돌아서, 사진도 다시 실행된 검사 것만 있어요. 모든 화면을 보려면 npm run pr:check -- --fresh 로 처음부터 돌려 주세요.</p>`;

    return `<section><h2>e2e</h2>${planList.length === 0 ? "" : `<ul>${planList.join("")}</ul>`}${rerunNote}${carousel}</section>`;
};

const STYLE = `<style>
:root{--bg:#fbfbfa;--panel:#fff;--text:#1d1d1b;--dim:#6b6b66;--line:#e6e5e1;--ok:#1f7a4d;--ok-bg:#e5f4ec;--bad:#b42318;--bad-bg:#fdecea;--warn:#8a5a00;--warn-bg:#fdf3dc;--muted:#6b6b66;--muted-bg:#efefec}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#141413;--panel:#1d1d1b;--text:#ececea;--dim:#a3a39e;--line:#33332f;--ok:#6fd3a0;--ok-bg:#14301f;--bad:#ff8a80;--bad-bg:#3a1714;--warn:#f2c46b;--warn-bg:#352a10;--muted:#a3a39e;--muted-bg:#2a2a27}}
:root[data-theme="dark"]{--bg:#141413;--panel:#1d1d1b;--text:#ececea;--dim:#a3a39e;--line:#33332f;--ok:#6fd3a0;--ok-bg:#14301f;--bad:#ff8a80;--bad-bg:#3a1714;--warn:#f2c46b;--warn-bg:#352a10;--muted:#a3a39e;--muted-bg:#2a2a27}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,-apple-system,"Segoe UI","Apple SD Gothic Neo","Malgun Gothic",sans-serif}
main{max-width:1080px;margin:0 auto;padding:32px 16px 64px}
header{margin-bottom:28px}
.eyebrow{margin:0;color:var(--dim);font-size:13px}
h1{margin:4px 0 8px;font-size:28px}
h1.ok{color:var(--ok)}h1.bad{color:var(--bad)}h1.warn{color:var(--warn)}
h2{font-size:18px;margin:0 0 12px}
.meta{margin:0;color:var(--dim);font-size:13px}
.alerts{list-style:none;padding:0;margin:16px 0 0;display:flex;flex-wrap:wrap;gap:8px}
.alerts li{padding:6px 10px;border-radius:8px;font-size:14px}
.alerts .bad{background:var(--bad-bg);color:var(--bad)}.alerts .warn{background:var(--warn-bg);color:var(--warn)}
section{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:20px;margin-bottom:20px;overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{text-align:left;vertical-align:top;padding:10px 8px;border-top:1px solid var(--line)}
thead th{border-top:0;color:var(--dim);font-weight:500;font-size:13px}
tbody th{font-weight:600;white-space:nowrap}
.num{white-space:nowrap;font-variant-numeric:tabular-nums}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap}
.badge.ok{background:var(--ok-bg);color:var(--ok)}.badge.bad{background:var(--bad-bg);color:var(--bad)}.badge.warn{background:var(--warn-bg);color:var(--warn)}.badge.muted{background:var(--muted-bg);color:var(--muted)}
.dim{color:var(--dim);font-size:13px;font-weight:400}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;overflow-wrap:anywhere}
.carousel{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-behavior:smooth;padding:12px 0 8px}
.slide{flex:0 0 min(88%,860px);scroll-snap-align:center;margin:0;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--bg)}
.slide.failed{border-color:var(--bad)}
.slide img{display:block;width:100%;max-height:70vh;object-fit:contain;background:var(--panel)}
figcaption{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 12px;font-size:13px;color:var(--dim)}
.pager{white-space:nowrap;font-variant-numeric:tabular-nums}
.pager a,.pager span[aria-hidden]{display:inline-block;padding:2px 10px;border:1px solid var(--line);border-radius:6px;color:var(--text);text-decoration:none}
.pager span[aria-hidden]{opacity:.35}
details summary{cursor:pointer;font-weight:600;margin-top:16px}
.cards{display:grid;gap:12px;margin-top:12px}
.item{border:1px solid var(--line);border-radius:10px;padding:14px 16px;background:var(--bg)}
.item.done{opacity:.75}
.item-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.item dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 12px;margin:10px 0 0;font-size:14px}
.item dt{color:var(--dim)}.item dd{margin:0}
.item fieldset{border:0;padding:0;margin:12px 0 0;display:grid;gap:6px}
.item legend{font-weight:600;margin-bottom:6px;padding:0}
.option{display:flex;gap:8px;align-items:flex-start;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);cursor:pointer}
.option.recommended{border-color:var(--ok)}
.option input{margin-top:4px;accent-color:var(--ok)}
.why,.resolution{margin:10px 0 0;font-size:14px}
.send{display:grid;gap:8px;margin-top:16px}
.send textarea{font:inherit;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--text)}
.send button{justify-self:start;font:inherit;font-weight:600;padding:8px 16px;border:0;border-radius:8px;background:var(--ok);color:var(--panel);cursor:pointer}
.send button:disabled{opacity:.5;cursor:default}
@media (max-width:640px){.item dl{grid-template-columns:1fr}tbody th{white-space:normal}h1{font-size:22px}}
</style>`;

/**
 * 보고서 한 장을 그린다
 *
 * @param {{ result: { base: string, checks: object[], e2e?: object[], changedFiles?: number, fingerprint?: string, finishedAt?: string },
 *           reviews: Record<string, object>, shots?: { src: string, caption: string, failed: boolean }[], fingerprint: string }} input
 */
export const renderReport = ({ result, reviews, shots = [], fingerprint }) =>
{
    const rows = Object.keys(REVIEWERS).map((key) => ({ key, review: reviews[key], status: reviewerStatus(reviews[key], fingerprint) }));
    const head = verdict(result.checks, rows.map((row) => row.status));
    const staleResult = result.fingerprint !== undefined && result.fingerprint !== fingerprint;
    const alerts = staleResult ? [["warn", "기계 점검 뒤 코드가 바뀌었어요. pr:check를 다시 돌려 주세요."], ...head.alerts] : head.alerts;
    const tone = staleResult && head.tone === "ok" ? "warn" : head.tone;
    const title = staleResult && head.tone === "ok" ? "확인할 것이 있어요" : head.title;
    const meta = [`기준 <code>${escapeHtml(result.base)}</code>`, ...(result.changedFiles === undefined ? [] : [`바뀐 파일 ${result.changedFiles}개`]), ...(result.finishedAt ? [when(result.finishedAt)] : [])];

    return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>pr:check 보고서</title>
${STYLE}
</head>
<body>
<main>
<header>
<p class="eyebrow">pr:check 보고서</p>
<h1 class="${tone}">${title}</h1>
<p class="meta">${meta.join(" · ")}</p>
${alerts.length === 0 ? "" : `<ul class="alerts">${alerts.map(([level, text]) => `<li class="${level}">${escapeHtml(text)}</li>`).join("")}</ul>`}
</header>
${machineSection(result.checks)}
${reviewerSection(rows)}
${findingsSection(rows)}
${e2eSection(result.e2e ?? [], shots)}
</main>
</body>
</html>
`;
};
