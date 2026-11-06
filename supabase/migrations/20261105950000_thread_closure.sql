-- 10c-5(코디네이터의 채널 세션): 끝난 스레드의 기록
-- (docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md 「다시 정한 것 2」)
--
-- thread_closure  스레드(뿌리 메시지 하나)가 끝났다는 기록. 스레드의 에이전트가 thread.done 을 부르거나 사람이 「완료」를 누르면 서고,
--                 끝난 스레드에 사람이 새 말을 남기면 지운다(다시 열림). 끝나면 커널이 코디네이터의 채널 세션에 알린다
--
-- ⚠ 뿌리 메시지마다 하나다. 다시 끝내면 이번 기록으로 바꾼다. channel_message 는 덧붙이기만 하므로(os.append_only) 끝남은 따로 둔다.
-- ⚠ 끝낸 이는 사람(by_user_id)이나 배포(by_instance_id) 가운데 하나이고 같은 테넌트의 행을 가리킨다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.thread_closure
(
    message_id uuid not null,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    at timestamptz not null,
    by_user_id uuid,
    by_instance_id uuid,
    result text not null check (length(result) <= 300),
    primary key (message_id, tenant_id),
    check (num_nonnulls(by_user_id, by_instance_id) = 1),
    foreign key (message_id, tenant_id) references os.channel_message (id, tenant_id) on delete cascade,
    foreign key (tenant_id, by_user_id) references os.member (tenant_id, user_id) on delete cascade,
    foreign key (by_instance_id, tenant_id) references os.instance (id, tenant_id) on delete cascade
);

-- RLS 는 모두 거절한다. 서버(service_role, 로컬에서는 소유자)만 표를 읽고 쓴다
do
$$
declare
    t text;
begin
    foreach t in array array['thread_closure']
    loop
        execute format('alter table os.%I enable row level security', t);
        execute format('revoke all on os.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on os.%I to service_role', t);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', t || '_deny_all', t);
    end loop;
end;
$$;
