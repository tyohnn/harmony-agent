-- 환경의 computer.drives 칸을 지운다. 공간은 배포 × 자리의 샌드박스 디스크 /drive/<공간>/ 에 통째로 맞추므로(실행 구조 C-3) 환경이 드라이브를
-- 붙이고 말고를 고르지 않는다. 컴퓨터가 뜬 설정의 사본(os.computer.spec)에서도 같은 칸을 지워, 지금 설정과 견줄 때 이 칸 때문에 옛 설정으로 읽히지 않게 한다.
--
-- ⚠ 번호는 합칠 때 main 의 맨 뒤로 옮길 수 있다.

update os.environment set computer = computer - 'drives' where computer ? 'drives';

update os.computer set spec = jsonb_set(spec, '{computer}', (spec -> 'computer') - 'drives') where spec -> 'computer' ? 'drives';
