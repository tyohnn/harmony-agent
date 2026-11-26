//! 드라이브 안의 경로.

use std::fmt;

use serde::{Deserialize, Serialize};

/// 드라이브 안의 경로. 늘 `/` 로 시작하고 빈 조각 · `.` · `..` 이 없다.
///
/// ⚠ **`..` 은 접지 않고 거절한다.** 접으면 `/a/../b` 가 `/b` 가 되어, 범위를 `/a` 로 받은 토큰이 `/b` 를
/// 가리키는 요청을 만들 수 있다. 접는 쪽이 늘 바르게 접는다고 믿는 대신 아예 만들지 못하게 한다.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct DrivePath(String);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PathError {
    /// `/` 로 시작하지 않는다.
    NotAbsolute,
    /// `..` 조각이 있다.
    ParentSegment,
    /// 제어 문자가 있다.
    ControlChar,
}

impl fmt::Display for PathError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let text = match self {
            Self::NotAbsolute => "경로는 / 로 시작해야 합니다",
            Self::ParentSegment => "경로에 .. 조각을 쓸 수 없습니다",
            Self::ControlChar => "경로에 제어 문자를 쓸 수 없습니다",
        };
        f.write_str(text)
    }
}

impl std::error::Error for PathError {}

impl DrivePath {
    /// 드라이브의 맨 위.
    pub fn root() -> Self {
        Self("/".to_owned())
    }

    /// 빈 조각과 `.` 은 접고, `..` · 제어 문자 · 상대 경로는 거절한다.
    pub fn parse(raw: &str) -> Result<Self, PathError> {
        if !raw.starts_with('/') {
            return Err(PathError::NotAbsolute);
        }
        if raw.chars().any(char::is_control) {
            return Err(PathError::ControlChar);
        }

        let mut segments = Vec::new();
        for segment in raw.split('/') {
            match segment {
                "" | "." => {}
                ".." => return Err(PathError::ParentSegment),
                name => segments.push(name),
            }
        }

        Ok(Self(format!("/{}", segments.join("/"))))
    }

    /// 바로 위 폴더. 맨 위에는 없다.
    pub fn parent(&self) -> Option<DrivePath> {
        if self.0 == "/" {
            return None;
        }
        let cut = self.0.rfind('/').unwrap_or(0);
        Some(if cut == 0 {
            Self::root()
        } else {
            Self(self.0[..cut].to_owned())
        })
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// `self` 가 `folder` 와 같거나 그 아래에 있는가. 조각 경계로만 본다.
    ///
    /// ⚠ 글자 접두어로 보면 `/reports-2026` 이 `/reports` 안으로 잡힌다. 그래서 접두어 뒤의 글자가 `/` 인지 본다.
    pub fn is_within(&self, folder: &DrivePath) -> bool {
        if folder.0 == "/" {
            return true;
        }

        match self.0.strip_prefix(folder.0.as_str()) {
            Some(rest) => rest.is_empty() || rest.starts_with('/'),
            None => false,
        }
    }
}

impl TryFrom<String> for DrivePath {
    type Error = PathError;

    fn try_from(raw: String) -> Result<Self, Self::Error> {
        Self::parse(&raw)
    }
}

impl From<DrivePath> for String {
    fn from(path: DrivePath) -> Self {
        path.0
    }
}

impl fmt::Display for DrivePath {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(raw: &str) -> DrivePath {
        DrivePath::parse(raw).expect("테스트의 경로는 바르다")
    }

    #[test]
    fn 빈_조각과_점은_접어서_같은_경로로_본다() {
        assert_eq!(p("//보고서/./3분기//"), p("/보고서/3분기"));
        assert_eq!(p("/").as_str(), "/");
    }

    #[test]
    fn 상위_폴더로_가는_조각이_든_경로는_만들어지지_않는다() {
        assert_eq!(DrivePath::parse("/a/../b"), Err(PathError::ParentSegment));
        assert_eq!(DrivePath::parse("/.."), Err(PathError::ParentSegment));
    }

    #[test]
    fn 슬래시로_시작하지_않는_경로는_만들어지지_않는다() {
        assert_eq!(
            DrivePath::parse("보고서/3분기"),
            Err(PathError::NotAbsolute)
        );
        assert_eq!(DrivePath::parse(""), Err(PathError::NotAbsolute));
    }

    #[test]
    fn 제어_문자가_든_경로는_만들어지지_않는다() {
        assert_eq!(DrivePath::parse("/a\nb"), Err(PathError::ControlChar));
    }

    #[test]
    fn 폴더_자신과_그_아래는_안이고_이름만_겹치는_형제_폴더는_밖이다() {
        let folder = p("/reports");
        assert!(p("/reports").is_within(&folder));
        assert!(p("/reports/q3.csv").is_within(&folder));
        assert!(!p("/reports-2026/q3.csv").is_within(&folder));
        assert!(!p("/").is_within(&folder));
    }

    #[test]
    fn 바로_위_폴더를_알려_주고_맨_위에는_위가_없다() {
        assert_eq!(p("/a/b/c.md").parent(), Some(p("/a/b")));
        assert_eq!(p("/a").parent(), Some(DrivePath::root()));
        assert_eq!(DrivePath::root().parent(), None);
    }

    #[test]
    fn 맨_위는_모든_경로를_품는다() {
        assert!(p("/a/b/c").is_within(&DrivePath::root()));
    }
}
