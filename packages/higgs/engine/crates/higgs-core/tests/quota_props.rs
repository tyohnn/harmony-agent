//! 날의 이름이 달력을 하루씩 세어 얻은 날짜와 같은가.

use higgs_core::quota::day_label;
use proptest::prelude::*;

/// 오라클: 1970-01-01 에서 해와 달을 하나씩 넘기며 센다. `day_label` 의 셈을 다시 부르지 않는다.
fn oracle(mut day: u64) -> String {
    let leap = |y: u64| (y.is_multiple_of(4) && !y.is_multiple_of(100)) || y.is_multiple_of(400);
    let mut year = 1970;
    loop {
        let days = if leap(year) { 366 } else { 365 };
        if day < days {
            break;
        }
        day -= days;
        year += 1;
    }
    let months = [
        31,
        if leap(year) { 29 } else { 28 },
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    let mut month = 0;
    while day >= months[month] {
        day -= months[month];
        month += 1;
    }
    format!("{year:04}-{:02}-{:02}", month + 1, day + 1)
}

proptest! {
    #[test]
    fn 어떤_날이든_이름은_달력을_하루씩_센_날짜와_같다(day in prop_oneof![0u64..800, 10_900u64..11_100, 0u64..200_000]) {
        prop_assert_eq!(day_label(day), oracle(day));
    }
}

proptest! {
    #[test]
    fn 어떤_시각이든_창의_시작은_그_시각_이하의_60초_배수이고_기다릴_초는_창의_끝을_넘긴다(
        now in prop_oneof![0u64..200_000, any::<u64>().prop_map(|n| n / 2)],
    ) {
        use higgs_core::quota::{minute_window, retry_after_secs};
        let start = minute_window(now);
        // 오라클: 60초 배수를 아래에서부터 센다.
        let oracle = (now / 60_000) * 60_000;
        prop_assert_eq!(start, oracle);
        let wait = retry_after_secs(now);
        prop_assert!((1..=60).contains(&wait));
        prop_assert!(now + wait * 1_000 >= start + 60_000);
        prop_assert!(now + (wait - 1) * 1_000 < start + 60_000);
    }
}
