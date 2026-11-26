//! 사용량을 세는 단위(요청의 종류 · UTC 날 · 1분 창)와 조직의 한도.
//!
//! 시계에 닿지 않는다. 지금 시각은 부르는 쪽(서버)이 밀리초로 넘긴다.

use serde::{Deserialize, Serialize};

/// 하루의 밀리초.
pub const DAY_MS: u64 = 86_400_000;

/// 요청 한도를 세는 창의 길이(1분). 창은 시각의 0초에서 시작해 다음 0초 전까지다(고정 창).
pub const WINDOW_MS: u64 = 60_000;

/// 조직의 한도. 비어 있으면 한도가 없다(서버의 기본값이 채운다).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Limits {
    /// 저장한 바이트(조직이 가진 조각 크기의 합)의 위 끝.
    #[serde(default)]
    pub max_bytes: Option<u64>,
    /// `main` 이 있는 드라이브 수의 위 끝.
    #[serde(default)]
    pub max_drives: Option<u64>,
    /// 1분 창 하나에 받는 요청 수. 서비스 키와 토큰으로 부른 요청을 조직마다 함께 센다.
    #[serde(default)]
    pub requests_per_minute: Option<u64>,
}

impl Limits {
    /// 이 한도에서 빈 칸을 `defaults` 로 채운다.
    pub fn or(self, defaults: Limits) -> Limits {
        Limits {
            max_bytes: self.max_bytes.or(defaults.max_bytes),
            max_drives: self.max_drives.or(defaults.max_drives),
            requests_per_minute: self.requests_per_minute.or(defaults.requests_per_minute),
        }
    }
}

/// 시각이 든 1분 창의 시작(밀리초).
pub fn minute_window(now_ms: u64) -> u64 {
    now_ms - now_ms % WINDOW_MS
}

/// 한도를 넘은 요청이 다시 시도할 때까지 기다릴 초. 지금 창이 끝나는 때까지를 올림한다(1~60).
pub fn retry_after_secs(now_ms: u64) -> u64 {
    let left = minute_window(now_ms) + WINDOW_MS - now_ms;
    left.div_ceil(1_000)
}

/// 창 안에서 `count` 번째 요청을 받는가. 한도가 없으면 늘 받는다.
pub fn within_rate(count: u64, limit: Option<u64>) -> bool {
    limit.is_none_or(|limit| count <= limit)
}

/// 날마다 세는 요청의 종류.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UsageKind {
    /// 세션 열기.
    Session,
    /// 조각 올리기.
    Upload,
    Commit,
    /// tree · 조각 · 이력 · 검색 읽기.
    Read,
    /// 제안에 의견 남기기.
    Comment,
}

impl UsageKind {
    pub const ALL: [UsageKind; 5] = [
        Self::Session,
        Self::Upload,
        Self::Commit,
        Self::Read,
        Self::Comment,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Session => "session",
            Self::Upload => "upload",
            Self::Commit => "commit",
            Self::Read => "read",
            Self::Comment => "comment",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|kind| kind.as_str() == raw)
    }
}

/// 유닉스 시각(밀리초)이 든 UTC 날의 차례. 1970-01-01 이 0 이다.
pub fn utc_day(now_ms: u64) -> u64 {
    now_ms / DAY_MS
}

/// UTC 날의 (해, 달, 날). 그레고리력으로 센다(Howard Hinnant 의 civil_from_days).
pub fn civil(day: u64) -> (i64, u32, u32) {
    let z = day as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    (y, m as u32, d as u32)
}

/// UTC 날의 이름(`YYYY-MM-DD`).
pub fn day_label(day: u64) -> String {
    let (y, m, d) = civil(day);
    format!("{y:04}-{m:02}-{d:02}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 날의_이름은_utc_로_센다() {
        assert_eq!(day_label(0), "1970-01-01");
        assert_eq!(day_label(11_016), "2000-02-29");
        assert_eq!(day_label(20_782), "2026-11-25");
        // 날의 끝 1 밀리초 전까지는 같은 날이고, 끝에서 다음 날이 된다.
        assert_eq!(utc_day(20_782 * DAY_MS + DAY_MS - 1), 20_782);
        assert_eq!(utc_day(20_783 * DAY_MS), 20_783);
    }

    #[test]
    fn 창은_0초에서_시작하고_다음_0초_전까지다() {
        assert_eq!(minute_window(120_000), 120_000);
        assert_eq!(minute_window(179_999), 120_000);
        assert_eq!(minute_window(180_000), 180_000);
        // 창의 처음에는 60초, 끝의 1밀리초 전에는 1초를 기다린다.
        assert_eq!(retry_after_secs(120_000), 60);
        assert_eq!(retry_after_secs(120_001), 60);
        assert_eq!(retry_after_secs(178_999), 2);
        assert_eq!(retry_after_secs(179_999), 1);
    }

    #[test]
    fn 한도까지의_요청은_받고_넘는_요청은_받지_않으며_한도가_없으면_늘_받는다() {
        assert!(within_rate(3, Some(3)));
        assert!(!within_rate(4, Some(3)));
        assert!(!within_rate(1, Some(0)));
        assert!(within_rate(u64::MAX, None));
    }

    #[test]
    fn 조직의_한도는_빈_칸만_기본값으로_채운다() {
        let defaults = Limits {
            max_bytes: Some(100),
            max_drives: Some(10),
            requests_per_minute: Some(600),
        };
        let own = Limits {
            max_bytes: Some(5),
            ..Limits::default()
        };
        assert_eq!(
            own.or(defaults),
            Limits {
                max_bytes: Some(5),
                ..defaults
            }
        );
        assert_eq!(Limits::default().or(Limits::default()), Limits::default());
        assert!(serde_json::from_str::<Limits>(r#"{"max_files":1}"#).is_err());
        assert_eq!(
            serde_json::from_str::<Limits>(r#"{"max_drives":2}"#).expect("JSON"),
            Limits {
                max_drives: Some(2),
                ..Limits::default()
            }
        );
    }

    #[test]
    fn 요청의_종류는_이름으로_오간다() {
        for kind in UsageKind::ALL {
            assert_eq!(UsageKind::parse(kind.as_str()), Some(kind));
            assert_eq!(
                serde_json::to_value(kind).expect("JSON"),
                serde_json::json!(kind.as_str())
            );
        }
        assert_eq!(UsageKind::parse("write"), None);
    }
}
