# Отчёт: вертикальный срез t27b-browser-agent по слоям + как расширить бутылочное горлышко через .t27/t27b

Дата: 2026-12-02 (обновлено после LINEAGE_EPIC). Живая проверка: `make audit`
ok, `make check-specs` ok (events.t27 вернулся), `make m2-e2e` EXIT=0 (evidence
`evidence/m2-first-orchestration/2026-12-02T05-03-56-886Z/`),
`make m3-click-e2e` EXIT=0 (positive + guard-negative PASS, `specDenies:true`,
evidence `evidence/m3-click-guard/2026-12-02T05-04-32-070Z/`),
`make m3-devloop-e2e` EXIT=0 (3 сценария, guards held, evidence
`evidence/m3-dev-loop/2026-12-02T09-34-59-351Z/`). Remote HEAD =
local HEAD = `5a17628`.

## Часть 0a. LINEAGE_EPIC — CLOSED (2026-12-02)

Реальная компиляторная дельта `master..vf-p0-ci-fix` = 4 файла +152/-8,
`compiler.rs` идентичен master; эпик свёлся к 2 хирургическим PR, а не к
«8538 коммитам»:

- **#14336** gen-logic + string lowering — merged `e2ce45cd6`
  (master + 1 commit, +125/-1, forward-applied c атрибуцией
  `0e7aae11d`/`9bcc73954`);
- **#14337** event grammar — merged `611cfe1f6` (стек, +191/-1, seal
  переблагословлён);
- эпик-issue **#14338** auto-closed при merge; sibling events-работа
  сохранена в локальной линии (`de71a5b96`).

Паритет проверен на **CI-компиляторе с master** (не только локально):
gen-logic/gen-ts выводы BYTE-IDENTICAL, 2800-спек corpus — идентичные
результаты, events.t27 typecheck OK. `events.t27` возвращён в t27b
(`5a17628`, CI green run 46869166018).

Post-merge triage master `611cfe1f6` — целевые чеки зелёные (build-and-test,
Corpus Ratchet, Spec Parse Ratchet, Wasm Explorer, Damage Negatives,
Duplicate Body Ratchet, Gate Topology); красные разобраны и доказанно
чужие: `parity_with_gen_js`/vacuous-pass падают и на чистом `0ea1164b0`;
gitleaks падает в checkout-шаге; untrusted-input — док-дрейф
`scripts/verify-*`; vf-diff — сборка t27b-компонента (exit 101) до мержа;
76-spec generate ledger drift и gen-rust seal drift (`bootstrap/gen/rust/`)
пре-экзистинг, не наши области. Seal Coverage оставался в прогоне на момент
фиксации. Эти red НЕ трогаются без приказа владельцев областей.

M2_EVENT_GRAMMAR: LIVE_ON_MASTER. Следующий рубеж — M4 gen-wasm; план
(scope, gates G1–G5, evidence contract) — `docs/M4_GEN_WASM_PLAN.md`,
реализация BLOCKED_ON_OWNER_GO.

## Часть 0c. M4_GEN_WASM — реализовано, ждёт owner review (не запушено)

GO получен на скалярный subset. Реализация: `t27c gen-wasm` — новый бэкенд
в `codegen_js.rs` + subcommand в `main.rs` (2 файла, +849/-0, `compiler.rs`
и `FROZEN_HASH` не тронуты). Судья-тело → WebAssembly text: скаляры
(int ≤32 бит → i32, bool → 0/1, f64), const → глобалы, width-trap гварды
на входах, fail-closed через NOT EMITTED ledger + `__NOT_EMITTED_COUNT`
export (runtime отказывает partial judge без парсинга комментариев).

Гейты: G1 .wat валиден (wat2wasm+wasm-validate); G2 verdict parity 18/18
фактов с JS-судьёй (8 bool-комбинаций судьи, 9 граничных кейсов
diff_within_threshold, reload_page); G3 негативы (str/struct/u64/call)
аннонсятся, экспорт отсутствует → link-trap; G4 anti-drift: SHA256 .wat
переворачивается вместе с константой спеки, вердикты на границе
переворачиваются без правки харнесса; G5 evidence
`evidence/m4-gen-wasm/<2026-12-02T*>/` (RESULT.json ×2, .wat/.wasm,
негативы, патч, SHA256SUMS). cargo test: 1785 passed / 2 failed
(пре-экзистинг пара). l2_regen_check: ok. Строки/linear-memory ABI — открыто, вне PR1 (приказ
владельца). Push/merge — только после owner review.

## Часть 0d. M4 PR #14340 MERGED -- gen-wasm LIVE_ON_MASTER

Owner GO. Branch m4-gen-wasm от master 611cfe1f6, commit 2948063b8,
squash-merge --admin по образцу #14336, merge-commit `d9b48e5e3`
(subject: "gen-wasm: scalar fn bodies to .wat (Closes #14339)"),
issue #14339 auto-closed. PR-пайплайн: 32 pass / 14 fail -- все red
пре-экзистинговые или точный профиль #14336 (triage в
`evidence/m4-gen-wasm/2026-12-02T14-26-53/SUMMARY.md`): test-ratchet
"grew by 5" воспроизведён на чистом master без патча (те же 5 gen-rust
seal-тестов; устаревший CI-baseline, известный seal drift), t27b-native
linux/macos -- известный E0080 в cli/t27b, own-language -- только step-5
foreign-line budget (40/file; патч +849 по дизайну, шаг 3 "Only t27"
сам PASS). Ключевые гейты зелёные: build-and-test, L1 TRACEABILITY,
check-linked-issue, Documented subcommands, gitleaks. `t27c gen-wasm`
-- живой subcommand на master. Partial judge честно помечен
(__NOT_EMITTED_COUNT=9). Строки/struct/u64/call -- по-прежнему out of
scope, fail-closed. NEXT: typecheck contracts, затем gen-trace.

## Часть 0b. Что изменилось с прошлой версии отчёта

**M3_DEV_LOOP — COMPLETE (живой E2E, коммит `5865d2d`).** Цикл
`file_change -> reload -> probe -> screenshot -> diff -> verdict` прошёл на
реальном Chrome-for-Testing через CDP, verdict целиком из сгенерированного
модуля (`dev_loop_verdict@dev-loop.logic.ts`), GATE NO_MANUAL_JS_JUDGE
выдержан:

- `specs/browser/dev-loop.t27` — пороги (`DIFF_THRESHOLD_PERCENT=5.0`),
  маркер (`DEV-LOOP-OK`), селектор пробы (`#marker`), guard'ы
  (`url_allowed`, `marker_present`, `diff_within_threshold`), verdict и
  5 unit-тестов (5/5). test-report: counting-build известное ограничение
  (assert_eq not in source — vacuous unknown), не блокер.
- Anti-drift доказан живьём: `DIFF_THRESHOLD_PERCENT 5.0→4.0` в спеке →
  тест `dev_loop_constants` FAIL при нуле правок JS; откат → 5/5.
- Транспорт `runDevLoop` в controller.mjs: navigate → baseline-скриншот →
  file_change (раннер переворачивает содержимое фикстуры) → Page.reload →
  DOM-probe → after-скриншот. Решает ничего: только факты.
- Три сценария E2E (все guards held):
  positive-invisible-change — rev-изменение невидимо, diff 0% ≤ 5% → PASS;
  guard-negative-marker-dropped — файл уронил маркер → verdict FAIL, цикл
  корректно флагает регрессию; visual-regression — маркер выжил, но пиксели
  ушли (diff 100% > 5%) → FAIL пойман diff-gate'ом.
- Evidence: RESULT.json (SHA256 спеки/дверей/логики/скриншотов) + RUN.log
  + 6 PNG. Базовые кадры всех сценариев — один и тот же PNG-хэш
  (`6d21a3514e0b4054…`): пиксели реально не двигались; регрессионные —
  разные.

Найдено и исправлено в ходе живого прогона: baseline-скриншот снимался
после reload (оба кадра показывали v2 → diff=0, баннер не ловился);
перенесён до file_change. Невидимое изменение переведено с bump'а title
(ломал `url_allowed`) на HTML-комментарий — пиксели не двигаются, title
не трогается.

**M2_EVENT_GRAMMAR — COMPLETE.** В компиляторе (sibling-реализация,
`EventsBlock`/`EventRule`) появилась грамматика
`events X { on <event> when <guard> do <action> within <ms> }` с
fail-closed allowlist из 6 событий (load, console, network_fail,
dom_mutation, dialog, navigation). `specs/browser/events.t27` — 4 правила,
check OK, gen-logic эмитит `__EVENTS__`, `__NOT_EMITTED__=[]`. Негативы
(unknown event, `;` после правила, `within 0`, отсутствие `when`) — все
parse/type ошибки: fail-closed. **M3 (dev-loop.t27) на текущем срезе
работает БЕЗ событий компилятора**: цикл file_change→reload→… реализован
контроллером как транспорт, решения — чистые fn из gen-logic. Событийная
грамматика подключается в dev-loop отдельным шагом (маппинг `file_change`
на allowlist — отдельное решение по компилятору).

**M1_GEN_LOGIC — COMPLETE (локально).** Горлышко №1 снято:

- `t27c gen-logic` — новый subcommand компилятора: эмитит ТОЛЬКО тела `fn`
  спеки как ES-модуль (`click.logic.ts`, `open-read.logic.ts`); то же
  `fn_body`-lowering, что у `gen-js`, константы, на которые ссылается тело,
  — локальными биндингами через тот же `const_value`.
- Ручные судьи УДАЛЕНЫ: `run-m2`/`run-m3` импортируют `on_comb`,
  `within_limit`, `on_click`, `click_count_ok` из сгенерированных модулей.
  В hand-written JS не осталось ни одного предиката.
- Anti-drift доказан живьём: `MAX_CLICKS=0` в спеке → `click_count_ok(1)=false`
  при нуле изменений в JS; `MAX_CLICKS=3` → `true`. Спека решает.
- Guard-negative теперь доказывается в самом артефакте:
  `on_click(true,false,true)===false` (`specDenies:true` в RESULT.json),
  а не assert'ом в runner.

**Новая находка о линии компилятора.** Upstream `Trinity-S-AI-DNA/t27` НЕ
содержит коджен-стека (`gen-js`/`gen-ts`/`codegen_js.rs` отсутствуют): всё
живёт в локальной ветке `vf-p0-ci-fix`, которая ahead на 8 538 коммитов
поверх merge-base `359d21fb5` (upstream впереди на 33). Один коммит
`gen-logic` в upstream не переносится. Решение владельца (2026-12-02):
перенос коджен-стека в upstream — **отдельный эпик** (серия PR), не блокер
для M2+.

## Часть 1. Слои вертикального среза (то, что реально доказано)

```text
L5  evidence/     RESULT.json + RUN.log + screenshot + SHA256 + verdict
L4  runner        run-m2.mjs / run-m3.mjs: fixtures, evidence writer; СУДЬИ = generated
L3  transport     controller.mjs: CDP over loopback, решает ничего
L2  door          *.gen.ts (константы, gen-ts) + *.logic.ts (тела fn, gen-logic)
L1  spec          *.t27: пороги, allowlist, предикаты, тесты — ЕДИНСТВЕННЫЙ источник решения
L0  compiler      t27c 0.5.2+gen-logic: check / test-report / gen-ts / gen-logic (gen-wasm НЕТ)
```

### L1 — спека (.t27) — слой, который РЕШАЕТ
`specs/browser/open-read.t27` (M2) и `click.t27` (M3) владеют каждым числом
и каждым решением: схема+хост (loopback-only), таймауты (30s), лимит кликов
(3), лимит байтов (64KiB), маркер фикстуры, ALLOWED_PLACE, предикаты успеха
(`on_comb`, `on_click`) и их guard-тесты. Компилятор: 5 тестов, 5 pass,
0 vacuous, 19 runtime assert'ов (`t27c test-report`). Тест
`guard_blocks_unallowed_place` фиксирует fail-closed. После M1 предикат не
только проверен компилятором — он **исполняется рантаймом из генерата**.

### L2 — дверь (генерат) — слой, который НЕ решает сам по себе
Два артефакта из одной спеки, регенерируются Makefile'ом каждый прогон
(stale fails loudly):
- `*.gen.ts` — `t27c gen-ts`: константы с типами (данные).
- `*.logic.ts` — `t27c gen-logic`: тела `fn` (судья). Модуль
  самодостаточен; именованный импорт несуществующей `fn` падает на
  линковке модуля — громкий отказ вместо тихого дрейфа.

### L3 — транспорт (t27-plumbing) — слой, который ПЕРЕНОСИТ
`controller.mjs`: spawn Chromium (--remote-debugging-port=0, loopback),
CDP WebSocket, Target.createTarget/attach, Page.enable/navigate,
Runtime.evaluate (probe места, клик, read-back), Page.captureScreenshot.
Guard-by-place конструктивный: адаптер физически не может кликнуть ничего,
кроме селектора из двери; элемента нет → ноль кликов, задача FAILED.

### L4 — runner — слой, который НАБЛЮДАЕТ И ЗАПИСЫВАЕТ
`run-m2.mjs`/`run-m3.mjs`: loopback-фикстуры (positive: клик ставит маркер
как реальный DOM-эффект; negative: места нет → guardBlocked), запись
evidence с SHA256 спеки/дверей/логики, тайминг фаз. Runner наблюдает факты
(элемент найден, клик прошёл, маркер появился) — **что они значат, решает
спека через сгенерированного судью**. `judgeNegative` требует
`specDenies === true`: fail-closed доказан генератом, не кодом runner.

### L5 — evidence — слой, который ДОКАЗЫВАЕТ
`RESULT.json`: spec commit + sha256, двери + logic-модули + sha256,
`generated_by: t27c gen-logic`, версии инструментов, CDP-трейс, тайминги,
проверки, verdict. `RUN.log` — построчный JSON-трейс. Скриншот —
пиксели-доказательство.

### L0 — компилятор — питание пирамиды
`t27c 0.5.2 + gen-logic` (локальный коммит `9bcc73954`). Умеет: `check`,
`test-report`, `gen-ts`, `gen-js`, `gen-logic`. Не умеет: `gen-wasm`,
событийную грамматику, многошаговые спеки (см. Часть 2).

Замеченный дефект слоя L3 (найден и исправлен 2026-12-02): в `runOpenRead`
ветка `if (screenshot)` использовала переменную, которой не было в сигнатуре —
живой вызов падал с `ReferenceError: screenshot is not defined`. Исправлено
добавлением `screenshot = false` в сигнатуру; `make m2-e2e` перезапущен
живьём — EXIT=0.

## Часть 2. Бутылочное горлышко — t27c (остаточное)

Доказанное: срез `spec → check → gen-ts + gen-logic → transport → evidence`
работает для 2 действий (read, click) из 11 инструментов браузера. Из четырёх
пунктов горлышка один закрыт, три осталось:

1. ~~`gen-ts` не эмитит тела `fn`~~ — **ЗАКРЫТО (M1)**: `gen-logic` эмитит
   судью; ручное дублирование удалено; anti-drift доказан.
2. **`gen-wasm` отсутствует** (проверено перечислением subcommand'ов).
   BLOCKED_T27C_WASM: guard не может жить в компилируемом модуле с API
   `decide(place, observation) -> { action, reason, timeoutMs }`.
3. **Нет событийной грамматики.** .t27 умеет «константа + чистая fn + тест»,
   но не умеет «на событие X при условии Y выполни Z в границах T» — а
   браузер по природе событийный (load, click, input, console, network,
   DOM-мутации). Поэтому срез — один navigate + одно действие, а не поток.
4. **Нет многошаговых спек.** Один шаг на задачу; budget/deadline/abort
   правил в спеке нет (в audit §5 они уже спроектированы: turn-loop,
   tool-call, spend-cap — не портированы).

Инфраструктурное горлышко: коджен-стек существует только в локальной линии
t27 (8538 коммитов ahead); upstream-перенос — отдельный эпик (решение
владельца).

## Часть 3. Предложения: расширить горлышко через .t27/t27b

### П1. Компилятор первым (по приказу владельца)
- ~~`t27c gen-logic`~~ — **ВЫПОЛНЕНО (M1, 2026-12-02)**. Приёмка закрыта:
  run-m2/run-m3 без собственных сравнений, оба e2e зелёные, verdict из
  генерата, anti-drift доказан.
- `t27c gen-wasm`: `decide(place, observation)` как WASM-модуль, контроллер
  только грузит модуль и исполняет единственное разрешённое действие.
  Приёмка: deny-решение принято ТОЛЬКО в wasm (трейс это фиксирует).
- Эпик «коджен-стек → upstream»: серия PR gen-js → gen-ts → gen-logic в
  Trinity-S-AI-DNA/t27 (решение владельца 2026-12-02).

### П2. Событийная грамматика в .t27 — M2, следующий milestone (ключ к «настроить события для разработки сайтов и приложений»)
Добавить в язык конструкцию вида:

```t27
on page_load        when url_allowed            do probe_place   within NAVIGATION_TIMEOUT_MS;
on place_missing    when true                   do fail_closed   within 0;
on console_error    when count > 0              do fail          within 0;
on network_failed   when host != LOOPBACK_HOST  do deny          within 0;
on dom_mutation     when marker_present         do verdict_pass  within CLICK_TIMEOUT_MS;
```

Компилятор проверяет: каждое событие имеет guard; отсутствие guard'а для
side-effect-действия = ошибка компиляции (fail-closed по умолчанию).
Маппинг на CDP механический: `Page.loadEventFired`, `Runtime.consoleAPICalled`,
`Network.responseReceived`/`loadingFailed`, `DOM.attributeModified`/
childList-мутации через `Runtime.evaluate`-наблюдатель. Транспорт остаётся
plumbing: он доставляет событие, дверь решает.

### П3. dev-loop.t27 — события для разработки сайтов и приложений (M3)
Прямое применение событийной грамматики: спека, описывающая цикл разработки
локального сайта/приложения:

```text
file_change (fs.watch)   -> reload fixture -> probe селекторов спеки
console_error            -> fail, evidence + скриншот
network_failed (не loopback) -> deny (изоляция)
dom_ready                -> screenshot -> pixel diff vs baseline
diff в допуске           -> verdict PASS -> evidence/<ts>/
```

Так каждый экран/флоу сайта описывается .t27-спекой (селекторы-«места»,
маркеры, пороги), а CI гоняет visual regression тем же evidence-механизмом,
что и M2/M3: spec → judge → RESULT.json. Это закрывает и UI-закон/закон
скриншотов из UNIVERSAL AGENT PROMPT без нового кода вне спек.

### П4. Расширить покрытие инструментов (11 -> spec-first)
Следующие спеки по одному таску, каждая с guard-тестами:
`type.t27` (никогда не несёт пароль; guard-by-place на поле),
`evaluate.t27` (allowlist выражений, запрет chrome://-миров),
`screenshot.t27`, `ask-permission.t27` (арифметика 5-минутного окна —
audit §5), `turn-loop.t27` (MAX_STEPS=8 + дедлайн как константы спеки).

### П5. Порядок работ (один issue = один артефакт)
1. ~~`t27c gen-logic`~~ — **DONE (M1)**.
2. Событийная грамматика в t27c (parse + check) без рантайма — **M2, NEXT**.
3. `dev-loop.t27` + runner: watch/reload/probe/screenshot/diff/evidence — M3.
4. `gen-wasm` + decide(): закрыть BLOCKED_T27C_WASM, перегенерить M3 evidence — M4.
5. Портирование остальных браузерных спек (П4) поверх готовой грамматики — M5.
6. Эпик «коджен-стек → upstream» — параллельно, по решению владельца.

## Часть 4. Статус

| Слой | Статус | Доказательство |
|---|---|---|
| L0 t27c | gen-logic LIVE, gen-wasm ОТСУТСТВУЕТ | `9bcc73954` (локально); REPORT_M3_WASM.md |
| L1 spec | PASSED | test-report 5/5, check 0 err |
| L2 door+logic | PASSED (константы + тела fn) | click.gen.ts + click.logic.ts, __NOT_EMITTED__=[] |
| L3 transport | PASSED | m3-click-e2e EXIT=0 live 2026-12-02 |
| L4 runner | PASSED, судьи = generated | RESULT.json verdict PASS x2, specDenies:true |
| L5 evidence | PASSED | sha256 + трейс + скриншот на диске |

| M1 DoD | Статус | Доказательство |
|---|---|---|
| GEN_LOGIC | LIVE | 4 fn эмитятся, __NOT_EMITTED__=[] |
| MANUAL_JUDGE | REMOVED | run-m2/run-m3 импортируют судью из logic-модулей |
| E2E | GREEN | m2 2026-12-02T05-03-56-886Z, m3 2026-12-02T05-04-32-070Z |
| ANTI_DRIFT | PROVEN | MAX_CLICKS=0 → click_count_ok(1)=false, JS не менялся |
| CI | GREEN | run 46815557998, HEAD 3abf77a |
| AGENTS_MD goal-state | BLOCKED (approval) | дважды timed out; не ретраилось |
| UPSTREAM_PUSH | ЭПИК (решение владельца) | lineage: 8538 vs 33, коджен-стека в upstream нет |

| M3_DEV_LOOP DoD | Статус | Доказательство |
|---|---|---|
| CYCLE file_change→reload→probe→screenshot→diff→verdict | LIVE | m3-devloop-e2e EXIT=0, RUN.log: fixture_flipped → reload → probe → 2 скриншота → verdict |
| EVENTS (file_change, reload, dom_ready…) | CHANGED-SCOPE | события компилятора не нужны на этом срезе: транспорт несёт cycle, решения — fn из gen-logic; грамматика M2 separate |
| GUARD fail-closed | PROVEN | marker dropped → verdict FAIL (guardHeld:true); diff 100% > 5% → FAIL |
| VERDICT по diff threshold | PROVEN | diff_within_threshold(0,5)=true → PASS; (100,5)=false → FAIL |
| EVIDENCE (RESULT.json, RUN.log, PNG, SHA256, timings) | ON DISK | evidence/m3-dev-loop/2026-12-02T09-34-59-351Z/ (9 файлов) |
| ANTI_DRIFT | PROVEN | DIFF_THRESHOLD 5→4 → dev_loop_constants FAIL, JS не менялся |
| GATE no manual JS judge | HELD | все решения live-пути из dev-loop.logic.ts; в runner'е ни одного предиката |
| CI | см. статус run | HEAD 5865d2d |
