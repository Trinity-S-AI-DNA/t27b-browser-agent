# M4_GEN_WASM — план (ждёт owner GO)

Статус: **PLANNED — NOT STARTED** (`BLOCKED_T27C_WASM` снимается этим планом, но реализация не начинается без приказа).

## Предмет

`t27c gen-wasm <spec.t27>` — новый бэкенд: тело `fn` спеки, опущенное в **WebAssembly**, как runtime-судья для окружений без JS-исполнителя (дев-луп на Node уже закрыт `gen-logic`; WASM нужен, когда судья обязан работать внутри браузерной песочницы или вне JS-рантайма).

`decide(place, observation) -> WASM`: тот же judge-модуль, что даёт `gen-logic`, но исполняемый через WASM runtime — вердикт считается в скомпилированном коде, а не интерпретируется.

## Почему blocker снят

`BLOCKED_T27C_WASM` был сформулирован до lineage-epic: CI-компилятор не имел ни gen-logic, ни event grammar. После #14336/#14337:

- `gen-logic` на master (e2ce45cd6) — lowering fn-тел уже реализовано; WASM-бэкенд переиспользует те же AST-walkи и `__NOT_EMITTED__`-дисциплину;
- образец «добавить бэкенд» есть: `gen-logic` = 1 коммит, +125/-1 (codegen_js.rs + main.rs);
- CI-компилятор собирается из master — каждый PR будет проверен тем же corpus-пайплайном, что и lineage-PR.

## Scope (предметно)

1. **PR «gen-wasm: scalar fn bodies to WebAssembly text (.wat)»** — старт с текстового формата: читается, диффается, без toolchain-зависимости. wabt/wasmtime — только в тестах.
   - integer/f64 скаляры, args, returns, сравнения, if/else, let-локалы — то же подмножество, что лоуерит `gen-logic` (T-правила из dev-loop.t27: `marker_present`, `diff_within_threshold` покрываются полностью).
   - строки — **вне первого PR** (в WASM нет строк; `marker_present(dom, marker)` требует host-функции или linear-memory ABI — отдельное решение, помечено OPEN).
   - `__NOT_EMITTED__` — та же fail-closed семантика: fn, которую бэкенд не смог опустить, объявляется в списке, judge-модуль отказывает при link.
2. **Паритет-гейт** — новый субкоманд не должен менять поведение существующих: corpus 2800 спек `check`-паритет, как в #14336.
3. **Runtime-харнесс** — исполняемый тест: `.wat` → wasm runtime → verdictы на корпусе t27b-спек сравниваются с вердиктами `gen-logic`-модулей на тех же фактах. Byte-parity НЕ требуется (разные целевые языки); требуется **верdict parity**: одинаковый verdict на одинаковых входах, включая пограничные (`diff == threshold`, пустые строки, width-границы).

## Gates

| Gate | Критерий |
|---|---|
| G1 typecheck | `t27c check` на всех спеках corpus — идентично до/после |
| G2 verdict parity | WASM-судья и JS-судья дают одинаковый PASS/FAIL на полном фактовом корпусе t27b (вкл. anti-drift кейсы) |
| G3 fail-closed | fn вне подмножества → `__NOT_EMITTED__` → judge отказывается исполняться; никакой silent-fallback |
| G4 no-drift | изменение .t27-константы меняет WASM-вердикт без правок рантайма (повтор anti-drift доказательства M1/M3) |
| G5 CI | оба PR: build-and-test + целевые чеки зелёные; красные разобраны как в #14336 |

## Evidence contract

- `evidence/m4-gen-wasm/<timestamp>/`: RESULT.json (SHA256 спеки, .wat, verdict-лог), RUN.log, verdict-parity таблица (spec × input × js-verdict × wasm-verdict), фейловые кейсы для fail-closed.
- Оба PR — с репродукциями красных чеков против чистого master, если таковые останутся (прецедент triage #14336).

## Вне scope (отдельные решения)

- строки/память ABI (`marker_present` на WASM — host-import или memory-copy контракт);
- экспорт в `.wasm` бинарный формат (wabt-зависимость в CI);
- gen-wasm для events-блока (реактивные правила остаются в gen-logic/транспорте).

## Definition of Done

```text
GOAL: M4_GEN_WASM
INPUT: dev-loop.t27 (и events.t27 после снятия OPEN-строк)
CYCLE: spec -> gen-wasm -> .wat -> runtime -> verdict
OUTPUT: verdict parity table, evidence SHA256, fail-closed proof, anti-drift proof
GATE: NO_VERDICT_WITHOUT_PARITY (G2)
STATE: BLOCKED_ON_OWNER_GO
```
