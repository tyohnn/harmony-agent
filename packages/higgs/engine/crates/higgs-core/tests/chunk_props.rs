//! 자르기의 속성 테스트. 「어떤 바이트든」 이라는 규칙이라 사다리 2단계다.

use higgs_core::chunk::{ChunkParams, split};
use proptest::prelude::*;

fn params() -> impl Strategy<Value = ChunkParams> {
    (1usize..64, 0u32..4, 1usize..4).prop_map(|(min, shift, mul)| {
        let avg = (min.next_power_of_two()) << shift;
        ChunkParams::new(min, avg, avg * mul).expect("만든 크기는 바르다")
    })
}

proptest! {
    #[test]
    fn 조각을_차례로_이으면_원래_바이트다(data in prop::collection::vec(any::<u8>(), 0..4096), params in params()) {
        let joined: Vec<u8> = split(&data, &params).into_iter().flat_map(|r| data[r].to_vec()).collect();
        prop_assert_eq!(joined, data);
    }

    #[test]
    fn 마지막_조각을_빼면_모든_조각은_아래_끝_이상이고_어떤_조각도_위_끝을_넘지_않는다(
        data in prop::collection::vec(any::<u8>(), 0..4096),
        params in params(),
    ) {
        let ranges = split(&data, &params);
        for (i, range) in ranges.iter().enumerate() {
            prop_assert!(range.len() <= params.max());
            prop_assert!(!range.is_empty());
            if i + 1 < ranges.len() {
                prop_assert!(range.len() >= params.min());
            }
        }
    }

    #[test]
    fn 자르는_자리는_앞의_바이트에만_달려_있다(
        data in prop::collection::vec(any::<u8>(), 1..4096),
        extra in prop::collection::vec(any::<u8>(), 1..512),
        params in params(),
    ) {
        // 뒤에 바이트를 붙여도, 붙이기 전의 마지막 조각을 뺀 앞 조각들은 그대로다.
        let before = split(&data, &params);
        let mut longer = data.clone();
        longer.extend(extra);
        let after = split(&longer, &params);
        let stable = before.len().saturating_sub(1);
        prop_assert_eq!(&before[..stable], &after[..stable]);
    }
}
