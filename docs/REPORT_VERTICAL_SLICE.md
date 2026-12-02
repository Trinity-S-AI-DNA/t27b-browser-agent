# Отчёт: вертикальный срез t27b-browser-agent по слоям + как расширить бутылочное горлышко через .t27/t27b

Дата: 2026-12-02. Живая проверка: `make audit` ok, `make check-specs` ok,
`make m3-click-e2e` EXIT=0 (positive + guard-negative PASS, evidence
`evidence/m3-click-guard/2026-12-02T02-36-55-757Z/`). Remote HEAD = local HEAD
= `b3ff442`, CI green (run 46398681202).

## Часть 1. Слои вертикального среза (то, что реально доказано)

```text
L5  evidence/     RESULT.json + RUN.log + screenshot + SHA256 + verdict
L4  runner        run-m2.mjs / run-m3.mjs: fixtures, judge, evidence writer
L3  transport     controller.mjs: CDP over loopback, решает ничего
L2  door          *.gen.ts: сгенерирован t27c gen-ts, ТОЛЬКО константы
L1  spec          *.t27: пороги, allowlist, предикаты, тесты
L0  compiler      t27c 0.5.2: check / test-report / gen-ts (gen-wasm НЕТ)
```

### L1 — спека (.t27) — слой, который РЕШАЕТ
`specs/browser/open-read.t27` (M2) и `click.t27` (M3) владеют каждым числом,
которое использует адаптер: схема+хост (loopback-only), таймауты (30s),
лимит кликов (3), лимит байтов (64KiB), маркер фикстуры, ALLOWED_PLACE.
Предикат успеха (`on_comb`, `on_click`) написан как `fn` и проверен
компилятором: 5 тестов, 5 pass, 0 vacuous, 19 runtime assert'ов
(t27c test-report). Тест `guard_blocks_unallowed_place` фиксирует fail-closed.

### L2 — дверь (генерат) — слой, который НЕ решает
`t27c gen-ts` эмитит ТОЛЬКО константы (`fn_bodies_not_emitted: true` в
RESULT.json). Логика предиката в рантайм НЕ попадает — компилятор доказал её
в процесссе, но рантайм применяет её «механически» заново.

### L3 — транспорт (t27-plumbing) — слой, который ПЕРЕНОСИТ
`controller.mjs`: spawn Chromium (--remote-debugging-port=0, loopback),
CDP WebSocket, Target.createTarget/attach, Page.enable/navigate,
Runtime.evaluate (probe места, клик, read-back), Page.captureScreenshot.
Guard-by-place конструктивный: адаптер физически не может кликнуть ничего,
кроме селектора из двери; элемента нет → ноль кликов, задача FAILED.

### L4 — runner — слой, который СУДИТ И ЗАПИСЫВАЕТ
`run-m3.mjs`: два loopback-фикстуры (positive: клик ставит маркер как
реальный DOM-эффект; negative: места нет → guardBlocked), механические
судьи `judgePositive`/`judgeNegative` (зеркало спечных предикатов),
запись evidence с SHA256 спеки и дверей, тайминг каждой фазы, verdict.

### L5 — evidence — слой, который ДОКАЗЫВАЕТ
`RESULT.json`: spec commit + sha256, двери + sha256, версии инструментов
(t27c 0.5.2, node 22), CDP-трейс, тайминги, проверки, verdict.
`RUN.log` — построчный JSON-трейс. Скриншот — пиксели-доказательство.

### L0 — компилятор — СУСОЙ ВСЕЙ ПИРАМИДЫ (см. Часть 2)

Замеченный дефект слоя L3 (найден и исправлен 2026-12-02): в `runOpenRead`
ветка `if (screenshot)` использовала переменную, которой не было в сигнатуре —
живой вызов падал с `ReferenceError: screenshot is not defined` (M2-путь был
сломан с момента добавления блока скриншота). Исправлено добавлением
`screenshot = false` в сигнатуру; `make m2-e2e` перезапущен живьём — EXIT=0,
свежее evidence `evidence/m2-first-orchestration/2026-12-02T02-39-58-756Z/`.

## Часть 2. Бутылочное горлышко — t27c

Доказанное: срез `spec → check → gen-ts → transport → evidence` работает
для 2 действий (read, click) из 11 инструментов браузера. Горлышко — не
адаптер и не браузер, а **генеративная мощность t27c**:

1. **`gen-ts` не эмитит тела `fn`.** Спека решает только декларативно
   (константы); предикат успеха в рантайме дублируется вручную в JS
   (judge-функции). Это осознанное дублирование и главный риск дрейфа:
   спека и runner могут разойтись молча.
2. **`gen-wasm` отсутствует** (проверено перечислением subcommand'ов
   v0.5.2). Отсюда BLOCKED_T27C_WASM: guard не может жить в компилируемом
   модуле с API `decide(place, observation) -> { action, reason, timeoutMs }`.
3. **Нет событийной грамматики.** .t27 умеет «константа + чистая fn + тест»,
   но не умеет «на событие X при условии Y выполни Z в границах T» — а
   браузер по природе событийный (load, click, input, console, network,
   DOM-мутации). Поэтому срез — один navigate + одно действие, а не поток.
4. **Нет многошаговых спек.** Один шаг на задачу; budget/deadline/abort
   правил в спеке нет (в audit §5 они уже спроектированы: turn-loop,
   tool-call, spend-cap — не портированы).

## Часть 3. Предложения: расширить горлышко через .t27/t27b

### П1. Компилятор первым (по твоему же приказу)
- `t27c gen-logic`: эмитить тела `fn` (как `.logic.ts` в t27-logic.mjs из
  источника, 358 loc — паттерн уже существует) → runner импортирует предикат
  из двери, JS-дублирование судьи умирает. Приёмка: run-m3 без собственных
  сравнений, e2e зелёный, verdict из двери.
- `t27c gen-wasm`: `decide(place, observation)` как WASM-модуль, контроллер
  только грузит модуль и исполняет единственное разрешённое действие.
  Приёмка: deny-решение принято ТОЛЬКО в wasm (трейс это фиксирует).

### П2. Событийная грамматика в .t27 (ключ к «настроить события для разработки сайтов и приложений»)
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

### П3. dev-loop.t27 — события для разработки сайтов и приложений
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

### П5. Порядок работ (M4+, один issue = один артефакт)
1. `t27c gen-logic` (снимает дублирование судьи) — малый, размораживает всё.
2. Событийная грамматика в t27c (parse + check) без рантайма.
3. `dev-loop.t27` + runner: watch/reload/probe/screenshot/diff/evidence.
4. `gen-wasm` + decide(): закрыть BLOCKED_T27C_WASM, перегенерить M3 evidence.
5. Портирование остальных браузерных спек (П4) поверх готовой грамматики.

## Часть 4. Статус

| Слой | Статус | Доказательство |
|---|---|---|
| L0 t27c | ГОЛОДНЫЙ (горлышко) | нет gen-wasm/gen-logic; REPORT_M3_WASM.md |
| L1 spec | PASSED | test-report 5/5, check 0 err |
| L2 door | PASSED (константы) | click.gen.ts, fn_bodies_not_emitted |
| L3 transport | PASSED | m3-click-e2e EXIT=0 live 2026-12-02 |
| L4 runner | PASSED | RESULT.json verdict PASS x2 |
| L5 evidence | PASSED | sha256 + трейс + скриншот на диске |
