# REVIEW.md — M4 gen-wasm (owner review packet, 2026-12-02)

Compiler base: t27c master `611cfe1f6` (clean, `~/t27-master-check`).
Patch: `gen-wasm.patch` — **2 files, +849/-0, zero modified/deleted lines**:
every existing line is untouched; the change is purely additive.

## Проверка по пунктам владельца

### 1. Нет скрытых side effects
- Патч содержит ровно 2 файла: `bootstrap/src/codegen_js.rs`, `bootstrap/src/main.rs`.
- `grep -c "^-" gen-wasm.patch` → только 2 заголовка `---` (сами пути), ни одной
  удалённой строки кода. Существующие функции `generate`, `generate_logic`,
  `expr_typed`, `fn_body`, диспетчи gen-ts/gen-js/gen-python — байт-неизменны.
- Единственный новый pub API: `pub fn generate_wasm(&Node, &str) -> Result<String, String>`
  — тот же контракт, что у `generate_logic`. Остальное — private (`fn`, `struct WasmModule`, `enum WTy`).
- `main.rs`: enum-вариант `GenWasm`, `fn run_gen_wasm` (образец `run_gen_logic`,
  с `ast_for_codegen`), ровно 2 диспатч-arm. Никаких новых зависимостей Cargo,
  никаких new .rs (правило владельца соблюдено — бэкенд живёт в `codegen_js.rs`).
- Доказательство отсутствия поведенческих side effects: регенерация gen-ts/gen-logic
  для закоммиченных спек — byte-identical; `cargo test -p t27c` 1785 passed /
  2 failed = пре-экзистинг пара (`parity_with_gen_js`, `vacuous-pass`), воспроизведённая
  на чистом master (epic #14338); `l2_regen_check.py --base 0ea1164b0` ok;
  `compiler.rs`/`FROZEN_HASH` не тронуты — seal не требуется.

### 2. Нет расширения поверхности без нужды
- Новая CLI-поверхность: ровно один subcommand `gen-wasm <spec.t27>`.
- Скалярный subset ровно по приказу: bool→0/1, int ≤32 бит→i32 (width-trap гварды
  на входах = семантика RangeError JS-артефакта), f64. u64/str/struct/call —
  отказ с явным сообщением в NOT EMITTED ledger, `__NOT_EMITTED_COUNT` export.
- Строки и linear-memory ABI: не реализованы, не заглушены фейком — OPEN по приказу.
- Unit-тесты: 2 новых (`gen_wasm_lowers_a_scalar_body_to_wat_the_spec_owns`,
  `gen_wasm_announces_text_it_cannot_lower_instead_of_lying`), оба green.
- Харнесс parity (`run-m4-wasm-parity.mjs`) — инфраструктура evidence в t27b,
  не входит в компиляторный патч.

### 3. Evidence full, hashes match, ledger updated
- `SHA256SUMS.txt`: 19 файлов, `shasum -c` → 0 mismatches (список не содержит
  сам себя — исправлено в этой ревизии).
- RESULT ×2: `PARITY_PARTIAL_JUDGE`, disagreements 0, link fail-closed 4/4,
  export-дельта = ровно аннонсированный set (частичный судья помечен честно).
- ANTI_DRIFT.md: SHA256 `.wat` 5.0=`b2a41deb…` vs 4.0=`ecbbce47…`, глобал
  `f64.const 4.0`, вердикты на границе перевёрнуты, харнесс не менялся.
- Ledger: `docs/REPORT_VERTICAL_SLICE.md` Часть 0c — в t27b commit `1072c26`
  (локально, не запушен).

## Что ревьюить (точки входа в патче)
1. `codegen_js.rs`: хедер-комментарий gen-wasm (scope/`__NOT_EMITTED_COUNT` контракт) →
   `WTy`/`wasm_valty`/`wasm_name` (отказ манглить имена и >32-бит) → `emit_expr`
   (литералы/унарные/бинарные/&&-|| через if) → `trap_guards` → `wasm_fn_body` →
   `wasm_stmts` → `generate_wasm` (assembly + ledger).
2. `main.rs`: док-коммент `run_gen_wasm` (одна строка, образец gen-logic),
   enum-вариант, 2 диспатча.
3. Тесты: два `#[test]` в конце файла.

## Статус
PUSH: BLOCKED_UNTIL_OWNER_GO. При GO: ветка от `611cfe1f6` → apply патча →
PR по образцу #14336 (squash, `(Closes #N)` в subject, `--admin`).
