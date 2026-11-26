//! tree: commit 시점의 파일 목록.
//!
//! 파일마다 내용의 해시 · 크기 · 조각 목록을 든다. 폴더는 따로 두지 않고 경로에서 나온다.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::chunk::{ChunkParams, split};
use crate::encode::Encoder;
use crate::hash::ContentHash;
use crate::path::DrivePath;

/// 조각 하나의 이름과 크기.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct ChunkRef {
    pub hash: ContentHash,
    pub size: u64,
}

/// 파일 하나. `hash` 는 파일 전체의 해시이고 `chunks` 를 차례로 이은 바이트의 해시와 같다.
///
/// `size` 는 조각 크기의 합이고 빈 조각은 없다. JSON 에서 읽을 때 이 둘을 확인한다. 해시가 바이트와 맞는지는
/// 바이트가 있는 쪽(저장소)이 확인한다.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "RawFileEntry")]
pub struct FileEntry {
    pub hash: ContentHash,
    pub size: u64,
    pub chunks: Vec<ChunkRef>,
}

#[derive(Deserialize)]
struct RawFileEntry {
    hash: ContentHash,
    size: u64,
    chunks: Vec<ChunkRef>,
}

impl TryFrom<RawFileEntry> for FileEntry {
    type Error = TreeError;

    fn try_from(raw: RawFileEntry) -> Result<Self, Self::Error> {
        let total = raw
            .chunks
            .iter()
            .try_fold(0u64, |sum, chunk| match chunk.size {
                0 => None,
                size => sum.checked_add(size),
            });
        if total != Some(raw.size) {
            return Err(TreeError::InconsistentEntry);
        }
        Ok(Self {
            hash: raw.hash,
            size: raw.size,
            chunks: raw.chunks,
        })
    }
}

/// 자른 조각 하나와 그 바이트.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Chunk<'a> {
    pub hash: ContentHash,
    pub bytes: &'a [u8],
}

impl FileEntry {
    /// 바이트를 잘라 파일 항목과 조각들을 만든다.
    pub fn from_bytes<'a>(bytes: &'a [u8], params: &ChunkParams) -> (Self, Vec<Chunk<'a>>) {
        let chunks: Vec<Chunk<'a>> = split(bytes, params)
            .into_iter()
            .map(|range| {
                let bytes = &bytes[range];
                Chunk {
                    hash: ContentHash::of(bytes),
                    bytes,
                }
            })
            .collect();
        let entry = Self {
            hash: ContentHash::of(bytes),
            size: bytes.len() as u64,
            chunks: chunks
                .iter()
                .map(|chunk| ChunkRef {
                    hash: chunk.hash,
                    size: chunk.bytes.len() as u64,
                })
                .collect(),
        };
        (entry, chunks)
    }
}

/// tree 의 이름. 내용(파일 목록)에서 나오므로 같은 목록이면 같은 이름이다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(transparent)]
pub struct TreeId(pub ContentHash);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TreeError {
    /// 맨 위(`/`)는 파일이 될 수 없다.
    RootIsNotAFile,
    /// 한 경로가 다른 파일의 폴더 자리에 있다(`/a` 파일과 `/a/b` 파일).
    PathConflict {
        path: DrivePath,
        existing: DrivePath,
    },
    /// 읽어 들인 파일 목록에 같은 경로가 둘 있다.
    DuplicatePath { path: DrivePath },
    /// 파일의 크기가 조각 크기의 합과 다르거나 빈 조각이 있다.
    InconsistentEntry,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "Vec<TreeFile>", into = "Vec<TreeFile>")]
pub struct Tree {
    files: BTreeMap<DrivePath, FileEntry>,
}

/// JSON 으로 오갈 때의 한 줄.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TreeFile {
    pub path: DrivePath,
    #[serde(flatten)]
    pub entry: FileEntry,
}

impl Tree {
    pub fn new() -> Self {
        Self::default()
    }

    /// 파일을 넣는다. 같은 경로에 있던 파일은 바뀐다.
    pub fn insert(&mut self, path: DrivePath, entry: FileEntry) -> Result<(), TreeError> {
        if path == DrivePath::root() {
            return Err(TreeError::RootIsNotAFile);
        }
        if let Some(existing) = self.conflict_with(&path) {
            return Err(TreeError::PathConflict {
                path,
                existing: existing.clone(),
            });
        }
        self.files.insert(path, entry);
        Ok(())
    }

    /// `path` 의 폴더 자리에 있는 파일이나, `path` 를 폴더로 삼는 파일.
    fn conflict_with(&self, path: &DrivePath) -> Option<&DrivePath> {
        // 위쪽: path 의 조상 가운데 파일인 것
        let mut ancestor = path.parent();
        while let Some(folder) = ancestor {
            if self.files.contains_key(&folder) {
                return self.files.get_key_value(&folder).map(|(key, _)| key);
            }
            ancestor = folder.parent();
        }
        // 아래쪽: path 아래의 파일. 같은 글자로 시작하는 경로는 정렬에서 이어 붙어 있으므로 그 구간만 본다.
        self.files
            .range(path.clone()..)
            .map(|(key, _)| key)
            .take_while(|key| key.as_str().starts_with(path.as_str()))
            .find(|key| *key != path && key.is_within(path))
    }

    pub fn remove(&mut self, path: &DrivePath) -> Option<FileEntry> {
        self.files.remove(path)
    }

    pub fn get(&self, path: &DrivePath) -> Option<&FileEntry> {
        self.files.get(path)
    }

    pub fn len(&self) -> usize {
        self.files.len()
    }

    pub fn is_empty(&self) -> bool {
        self.files.is_empty()
    }

    /// 경로 순서로 파일을 돈다.
    pub fn files(&self) -> impl Iterator<Item = (&DrivePath, &FileEntry)> {
        self.files.iter()
    }

    /// 이 폴더들과 그 아래 파일만 남긴다. 토큰의 범위로 보여 줄 때 쓴다.
    pub fn restrict(&self, folders: &[DrivePath]) -> Tree {
        Tree {
            files: self
                .files
                .iter()
                .filter(|(path, _)| folders.iter().any(|folder| path.is_within(folder)))
                .map(|(path, entry)| (path.clone(), entry.clone()))
                .collect(),
        }
    }

    /// 내용에서 나온 이름.
    ///
    /// 조각 목록도 이름에 들어간다. 그래서 같은 바이트라도 다른 크기로 자르면 다른 이름이 된다. 조각 크기는 Higgs 하나에
    /// 하나(`ChunkParams::DEFAULT`)로 고정하고, 클라이언트도 같은 크기로 자른다.
    pub fn id(&self) -> TreeId {
        let mut encoder = Encoder::new("higgs/tree/v1");
        encoder.u64(self.files.len() as u64);
        for (path, entry) in &self.files {
            encoder
                .bytes(path.as_str().as_bytes())
                .bytes(entry.hash.as_bytes())
                .u64(entry.size)
                .u64(entry.chunks.len() as u64);
            for chunk in &entry.chunks {
                encoder.bytes(chunk.hash.as_bytes()).u64(chunk.size);
            }
        }
        TreeId(ContentHash::of(&encoder.finish()))
    }
}

impl TryFrom<Vec<TreeFile>> for Tree {
    type Error = TreeError;

    fn try_from(files: Vec<TreeFile>) -> Result<Self, Self::Error> {
        let mut tree = Tree::new();
        for file in files {
            if tree.get(&file.path).is_some() {
                return Err(TreeError::DuplicatePath { path: file.path });
            }
            tree.insert(file.path, file.entry)?;
        }
        Ok(tree)
    }
}

impl From<Tree> for Vec<TreeFile> {
    fn from(tree: Tree) -> Self {
        tree.files
            .into_iter()
            .map(|(path, entry)| TreeFile { path, entry })
            .collect()
    }
}

impl std::fmt::Display for TreeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::RootIsNotAFile => f.write_str("드라이브의 맨 위는 파일이 될 수 없습니다"),
            // 겹친 파일의 경로는 알리지 않는다. 범위 밖 파일일 수 있다.
            Self::PathConflict { path, .. } => {
                write!(f, "{path} 가 다른 파일과 폴더 자리가 겹칩니다")
            }
            Self::DuplicatePath { path } => write!(f, "{path} 가 두 번 나옵니다"),
            Self::InconsistentEntry => {
                f.write_str("파일의 크기가 조각 크기의 합과 다르거나 빈 조각이 있습니다")
            }
        }
    }
}

impl std::error::Error for TreeError {}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(raw: &str) -> DrivePath {
        DrivePath::parse(raw).expect("테스트의 경로는 바르다")
    }

    fn entry(text: &str) -> FileEntry {
        FileEntry::from_bytes(text.as_bytes(), &ChunkParams::DEFAULT).0
    }

    #[test]
    fn 파일의_해시는_조각을_이은_바이트의_해시이고_크기는_조각_크기의_합이다() {
        let params = ChunkParams::new(4, 8, 16).expect("바른 크기");
        let bytes = b"the quick brown fox jumps over the lazy dog, twice over";
        let (file, chunks) = FileEntry::from_bytes(bytes, &params);
        assert_eq!(file.hash, ContentHash::of(bytes));
        assert_eq!(file.size, bytes.len() as u64);
        assert_eq!(file.chunks.iter().map(|c| c.size).sum::<u64>(), file.size);
        assert_eq!(chunks.len(), file.chunks.len());
        for (chunk, reference) in chunks.iter().zip(&file.chunks) {
            assert_eq!(chunk.hash, ContentHash::of(chunk.bytes));
            assert_eq!(chunk.hash, reference.hash);
        }
    }

    #[test]
    fn 빈_파일은_조각이_없고_크기가_0이다() {
        let (file, chunks) = FileEntry::from_bytes(b"", &ChunkParams::DEFAULT);
        assert!(chunks.is_empty() && file.chunks.is_empty());
        assert_eq!(file.size, 0);
        assert_eq!(file.hash, ContentHash::of(b""));
    }

    #[test]
    fn 맨_위는_파일이_될_수_없다() {
        assert_eq!(
            Tree::new().insert(DrivePath::root(), entry("x")),
            Err(TreeError::RootIsNotAFile)
        );
    }

    #[test]
    fn 파일_경로가_다른_파일의_폴더_자리와_겹치면_넣지_않는다() {
        let mut tree = Tree::new();
        tree.insert(p("/a"), entry("x")).expect("첫 파일");
        assert_eq!(
            tree.insert(p("/a/b.md"), entry("y")),
            Err(TreeError::PathConflict {
                path: p("/a/b.md"),
                existing: p("/a")
            })
        );

        let mut tree = Tree::new();
        tree.insert(p("/a/b.md"), entry("y")).expect("첫 파일");
        assert_eq!(
            tree.insert(p("/a"), entry("x")),
            Err(TreeError::PathConflict {
                path: p("/a"),
                existing: p("/a/b.md")
            })
        );
    }

    #[test]
    fn 폴더_자리가_겹친_오류는_겹친_다른_파일의_경로를_알리지_않는다() {
        let error = TreeError::PathConflict {
            path: p("/a/b.md"),
            existing: p("/a"),
        };
        assert!(!error.to_string().contains("/a "), "{error}");
        assert!(error.to_string().starts_with("/a/b.md"), "{error}");
    }

    #[test]
    fn 이름만_겹치는_형제_파일은_함께_둔다() {
        let mut tree = Tree::new();
        tree.insert(p("/a"), entry("x")).expect("첫 파일");
        tree.insert(p("/ab/c"), entry("y"))
            .expect("형제는 겹치지 않는다");
        assert_eq!(tree.len(), 2);
    }

    #[test]
    fn 같은_경로에_다시_넣으면_바뀐다() {
        let mut tree = Tree::new();
        tree.insert(p("/a"), entry("x")).expect("첫 파일");
        tree.insert(p("/a"), entry("y")).expect("같은 경로");
        assert_eq!(tree.get(&p("/a")), Some(&entry("y")));
    }

    #[test]
    fn 같은_파일_목록은_넣은_순서와_상관없이_같은_이름이다() {
        let mut first = Tree::new();
        first.insert(p("/a"), entry("x")).expect("넣기");
        first.insert(p("/b/c"), entry("y")).expect("넣기");
        let mut second = Tree::new();
        second.insert(p("/b/c"), entry("y")).expect("넣기");
        second.insert(p("/a"), entry("x")).expect("넣기");
        assert_eq!(first.id(), second.id());

        second.insert(p("/b/c"), entry("z")).expect("넣기");
        assert_ne!(first.id(), second.id());
        assert_ne!(Tree::new().id(), first.id());
    }

    #[test]
    fn 범위로_좁히면_그_폴더와_그_아래_파일만_남는다() {
        let mut tree = Tree::new();
        for raw in [
            "/reports/q3.csv",
            "/reports-2026/q3.csv",
            "/memo.md",
            "/reports/old/q1.csv",
        ] {
            tree.insert(p(raw), entry(raw)).expect("넣기");
        }
        let narrowed = tree.restrict(&[p("/reports")]);
        let paths: Vec<&str> = narrowed.files().map(|(path, _)| path.as_str()).collect();
        assert_eq!(paths, vec!["/reports/old/q1.csv", "/reports/q3.csv"]);
        assert_eq!(tree.restrict(&[DrivePath::root()]), tree);
        assert!(tree.restrict(&[]).is_empty());
    }

    #[test]
    fn json_으로_들어온_tree_에_같은_경로가_둘이면_거절한다() {
        // "/a" 와 "//a/." 는 읽으면 같은 경로다. 뒤의 것이 조용히 이기면, 원문을 보는 쪽과 Higgs 가 다른 파일을 본다.
        let mut first = serde_json::to_value(entry("x")).expect("직렬화");
        first["path"] = "/a".into();
        let mut second = serde_json::to_value(entry("y")).expect("직렬화");
        second["path"] = "//a/.".into();
        assert!(
            serde_json::from_value::<Tree>(serde_json::Value::Array(vec![first, second])).is_err()
        );
    }

    #[test]
    fn json_으로_들어온_파일의_크기가_조각_크기의_합과_다르면_거절한다() {
        let mut file = serde_json::to_value(entry("hello")).expect("직렬화");
        file["size"] = 999.into();
        assert!(serde_json::from_value::<FileEntry>(file.clone()).is_err());

        let mut empty_chunks = serde_json::to_value(entry("hello")).expect("직렬화");
        empty_chunks["chunks"] = serde_json::json!([]);
        assert!(serde_json::from_value::<FileEntry>(empty_chunks).is_err());

        let mut zero_chunk = serde_json::to_value(entry("")).expect("직렬화");
        zero_chunk["chunks"] =
            serde_json::json!([{ "hash": ContentHash::of(b"").to_hex(), "size": 0 }]);
        assert!(serde_json::from_value::<FileEntry>(zero_chunk).is_err());

        let back: FileEntry =
            serde_json::from_value(serde_json::to_value(entry("hello")).expect("직렬화"))
                .expect("바른 항목");
        assert_eq!(back, entry("hello"));
    }

    /// ⚠ 이름의 바이트 모양(`encode.rs`)을 바꾸면 이 값이 바뀐다. 그러면 저장된 모든 tree 와 commit 의 이름이 달라진다.
    #[test]
    fn tree_의_이름은_정한_값에서_바뀌지_않는다() {
        let mut tree = Tree::new();
        tree.insert(p("/보고서/3분기.csv"), entry("a,b\n1,2\n"))
            .expect("넣기");
        assert_eq!(Tree::new().id().0.to_hex(), GOLDEN_EMPTY_TREE);
        assert_eq!(tree.id().0.to_hex(), GOLDEN_TREE);
    }

    const GOLDEN_EMPTY_TREE: &str =
        "5fb897b2d7982ce32337b10c787391cf1e257bf6aab946405b8b8b7d9a64c670";
    const GOLDEN_TREE: &str = "67a255355926defabaa5d6512f4b8c192007ed25d445d3602285ae37aacdb87b";

    #[test]
    fn json_으로_들어온_tree_도_폴더_자리가_겹치면_거절한다() {
        let file = serde_json::to_value(entry("x")).expect("직렬화");
        let mut a = file.clone();
        a["path"] = "/a".into();
        let mut b = file;
        b["path"] = "/a/b".into();
        let raw = serde_json::Value::Array(vec![a, b]);
        assert!(serde_json::from_value::<Tree>(raw).is_err());
    }
}
