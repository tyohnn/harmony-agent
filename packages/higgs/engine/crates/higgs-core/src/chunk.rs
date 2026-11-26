//! 파일을 내용 기준으로 자르기(content-defined chunking).
//!
//! 자르는 자리를 바이트 위치가 아니라 내용으로 정한다. 그래서 파일 가운데에 몇 바이트가 끼어들어도 그 뒤의 자르는
//! 자리가 함께 밀리지 않고, 뒤쪽 조각은 해시가 그대로라 다시 올리지 않는다. 방식은 gear 해시(FastCDC 계열)다.

use std::ops::Range;

/// 조각 크기의 아래 끝 · 목표 · 위 끝(바이트).
///
/// 아래 끝을 지난 뒤 바이트마다 목표 분의 1 확률로 자르므로, 조각의 평균 크기는 대략 아래 끝 + 목표다.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ChunkParams {
    min: usize,
    avg: usize,
    max: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChunkParamsError {
    /// `0 < min <= avg <= max` 가 아니다.
    OutOfOrder,
    /// `avg` 가 2의 거듭제곱이 아니다.
    AvgNotPowerOfTwo,
}

impl std::fmt::Display for ChunkParamsError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::OutOfOrder => "조각 크기는 0 < 아래 끝 <= 목표 <= 위 끝이어야 합니다",
            Self::AvgNotPowerOfTwo => "조각 크기의 목표는 2의 거듭제곱이어야 합니다",
        })
    }
}

impl std::error::Error for ChunkParamsError {}

impl ChunkParams {
    /// 기본값: 16KiB · 64KiB · 256KiB.
    pub const DEFAULT: Self = Self {
        min: 16 * 1024,
        avg: 64 * 1024,
        max: 256 * 1024,
    };

    pub fn new(min: usize, avg: usize, max: usize) -> Result<Self, ChunkParamsError> {
        if min == 0 || min > avg || avg > max {
            return Err(ChunkParamsError::OutOfOrder);
        }
        if !avg.is_power_of_two() {
            return Err(ChunkParamsError::AvgNotPowerOfTwo);
        }
        Ok(Self { min, avg, max })
    }

    pub fn min(&self) -> usize {
        self.min
    }

    pub fn max(&self) -> usize {
        self.max
    }

    pub fn avg(&self) -> usize {
        self.avg
    }
}

/// 자르는 자리를 돌려준다. 범위들은 빈틈없이 이어져 `0..data.len()` 을 덮고, 빈 데이터는 조각이 없다.
pub fn split(data: &[u8], params: &ChunkParams) -> Vec<Range<usize>> {
    let mut ranges = Vec::new();
    let mut start = 0;
    while start < data.len() {
        let end = start + cut(&data[start..], params);
        ranges.push(start..end);
        start = end;
    }
    ranges
}

/// 앞에서부터 첫 조각의 길이. 아래 끝까지는 자르지 않고, 위 끝에서는 반드시 자른다.
fn cut(data: &[u8], params: &ChunkParams) -> usize {
    if data.len() <= params.min {
        return data.len();
    }
    let limit = data.len().min(params.max);
    // 지문은 바이트마다 한 칸씩 왼쪽으로 밀리므로, 높은 비트일수록 더 먼 앞 바이트까지 담는다(최대 64바이트).
    // 경계는 높은 비트로 본다. 낮은 비트로 보면 마지막 몇 바이트만 보게 되어, 같은 바이트가 이어질 때 지문이 굳는다.
    let bits = params.avg.trailing_zeros();
    let mask = if bits == 0 {
        0
    } else {
        u64::MAX << (64 - bits)
    };
    let mut fingerprint: u64 = 0;
    for (i, byte) in data.iter().enumerate().take(limit) {
        fingerprint = (fingerprint << 1).wrapping_add(GEAR[*byte as usize]);
        if i + 1 >= params.min && fingerprint & mask == 0 {
            return i + 1;
        }
    }
    limit
}

/// gear 해시의 표. 바이트마다 고정한 의사 난수 64비트다. 표가 바뀌면 자르는 자리가 모두 바뀌므로 고치지 않는다.
const GEAR: [u64; 256] = gear_table();

const fn gear_table() -> [u64; 256] {
    let mut table = [0u64; 256];
    let mut state: u64 = 0x4869_6767_7344_7276; // "HiggsDrv"
    let mut i = 0;
    while i < 256 {
        // splitmix64
        state = state.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = state;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        table[i] = z ^ (z >> 31);
        i += 1;
    }
    table
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 시드로 만든 의사 난수 바이트. 테스트마다 같은 값이다.
    fn noise(seed: u64, len: usize) -> Vec<u8> {
        let mut state = seed;
        (0..len)
            .map(|_| {
                state = state
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                (state >> 33) as u8
            })
            .collect()
    }

    #[test]
    fn 빈_데이터는_조각이_없다() {
        assert!(split(&[], &ChunkParams::DEFAULT).is_empty());
    }

    /// 같은 바이트가 이어진 데이터. gear 해시가 경계를 만들지 않는 값을 골라, 위 끝에서만 자르는지 본다.
    fn no_boundary(len: usize, params: &ChunkParams) -> Vec<u8> {
        let byte = (0u8..=255)
            .find(|b| {
                split(&vec![*b; params.max() * 4], params)
                    .iter()
                    .all(|r| r.len() == params.max() || r.end == params.max() * 4)
            })
            .expect("경계를 만들지 않는 바이트가 있다");
        vec![byte; len]
    }

    #[test]
    fn 아래_끝과_길이가_같은_데이터는_조각_하나이고_한_바이트_더하면_자를_수_있다() {
        let params = ChunkParams::new(64, 256, 1024).expect("바른 크기");
        assert_eq!(split(&noise(3, 64), &params), vec![0..64]);
        let ranges = split(&noise(3, 65), &params);
        assert_eq!(ranges.first().map(|r| r.start), Some(0));
        assert_eq!(ranges.last().map(|r| r.end), Some(65));
    }

    #[test]
    fn 경계가_없는_데이터는_위_끝에서_자르고_남은_한_바이트는_따로다() {
        let params = ChunkParams::new(64, 256, 1024).expect("바른 크기");
        assert_eq!(split(&no_boundary(1024, &params), &params), vec![0..1024]);
        assert_eq!(
            split(&no_boundary(1025, &params), &params),
            vec![0..1024, 1024..1025]
        );
        assert_eq!(split(&no_boundary(4096, &params), &params).len(), 4);
    }

    #[test]
    fn 같은_바이트가_이어지면_마지막을_빼고_조각_크기가_모두_같다() {
        // 같은 바이트가 이어지면 지문이 64바이트 안에 한 값으로 굳는다. 그래서 아래 끝마다 자르거나 위 끝에서만 자르고,
        // 어느 쪽이든 같은 크기의 조각이 되풀이되어 중복 제거가 잘 된다.
        let params = ChunkParams::new(64, 256, 4096).expect("바른 크기");
        for byte in 0u8..=255 {
            let ranges = split(&vec![byte; 16 * 1024], &params);
            let first = ranges[0].len();
            assert!(
                first == params.min() || first == params.max(),
                "바이트 {byte}: {first}"
            );
            assert!(
                ranges[..ranges.len() - 1].iter().all(|r| r.len() == first),
                "바이트 {byte}"
            );
        }
    }

    #[test]
    fn 앞의_64바이트보다_먼_바이트도_자르는_자리를_바꾼다() {
        // 높은 비트로 경계를 보므로 지문에 먼 앞 바이트까지 담긴다. 낮은 비트로 보면 마지막 몇 바이트만 남는다.
        let params = ChunkParams::new(64, 256, 4096).expect("바른 크기");
        let base = noise(9, 8 * 1024);
        let differs = (0..64).any(|seed| {
            let mut other = base.clone();
            other[100] ^= 1 + seed as u8;
            split(&base, &params)[0] != split(&other, &params)[0]
        });
        assert!(differs || split(&base, &params)[0].end <= 100);
    }

    /// ⚠ 자르는 자리를 바꾸는 수정(GEAR 표 · 경계 판정)은 이 값을 바꾼다. 그러면 모든 파일이 다른 조각이 되어 중복 제거가 깨진다.
    #[test]
    fn 자르는_자리는_정한_값에서_바뀌지_않는다() {
        let params = ChunkParams::new(256, 1024, 4096).expect("바른 크기");
        let cuts: Vec<usize> = split(&noise(42, 16 * 1024), &params)
            .iter()
            .map(|r| r.end)
            .collect();
        assert_eq!(cuts, GOLDEN_CUTS);
    }

    const GOLDEN_CUTS: &[usize] = &[
        1005, 1567, 2378, 2638, 2992, 4136, 5015, 5908, 6599, 6869, 9151, 10399, 11686, 12024,
        13060, 13560, 15661, 16384,
    ];

    #[test]
    fn 아래_끝보다_작은_데이터는_조각_하나다() {
        let data = noise(1, 100);
        assert_eq!(split(&data, &ChunkParams::DEFAULT), vec![0..100]);
    }

    #[test]
    fn 크기의_오류는_합니다체로_알린다() {
        assert_eq!(
            ChunkParamsError::OutOfOrder.to_string(),
            "조각 크기는 0 < 아래 끝 <= 목표 <= 위 끝이어야 합니다"
        );
        assert_eq!(
            ChunkParamsError::AvgNotPowerOfTwo.to_string(),
            "조각 크기의 목표는 2의 거듭제곱이어야 합니다"
        );
    }

    #[test]
    fn 크기의_순서가_어긋나거나_목표가_2의_거듭제곱이_아니면_만들지_않는다() {
        assert_eq!(
            ChunkParams::new(0, 64, 128),
            Err(ChunkParamsError::OutOfOrder)
        );
        assert_eq!(
            ChunkParams::new(128, 64, 256),
            Err(ChunkParamsError::OutOfOrder)
        );
        assert_eq!(
            ChunkParams::new(16, 64, 32),
            Err(ChunkParamsError::OutOfOrder)
        );
        assert_eq!(
            ChunkParams::new(16, 60, 128),
            Err(ChunkParamsError::AvgNotPowerOfTwo)
        );
        assert!(ChunkParams::new(16, 64, 256).is_ok());
    }

    #[test]
    fn 가운데에_바이트를_끼워_넣어도_뒤쪽_조각은_대부분_그대로다() {
        let params = ChunkParams::new(256, 1024, 4096).expect("바른 크기");
        let before = noise(7, 256 * 1024);
        let mut after = before.clone();
        let at = before.len() / 2;
        after.splice(at..at, *b"inserted!!");

        let tail = |data: &[u8], from: usize| -> Vec<Vec<u8>> {
            split(data, &params)
                .into_iter()
                .filter(|r| r.start >= from)
                .map(|r| data[r].to_vec())
                .collect()
        };
        let old_tail = tail(&before, at + 8 * 1024);
        let new_tail = tail(&after, at + 8 * 1024);
        let kept = old_tail.iter().filter(|c| new_tail.contains(c)).count();

        assert!(old_tail.len() > 20, "뒤쪽 조각이 충분히 많아야 의미가 있다");
        assert!(
            kept * 10 >= old_tail.len() * 9,
            "{kept}/{} 만 남았다",
            old_tail.len()
        );
    }
}
