# Blood 0.0.29 traps for ORC BLOOD

ORC BLOOD pins **Blood 0.0.29**. Statements go one per line (`;` is optional, or separates statements on one line), comments are `//` and `///` only (no `/* */`), and there are no imports.

Inside a game folder, ask the compiler before guessing:

```sh
orc blood guide list                  # all topics (std, language, ownership, effects, traps, testing, ...)
orc blood guide std                   # compact stdlib signatures
orc blood map --sig 'kit.*'           # list signatures in kit or std (e.g. 'std.text.*')
orc blood show --docs std.Vec.retain  # docs, signature (--sig), or callers (--callers)
```

In-game canonical source (every snippet verified against Blood 0.0.29): `engine/docs/blood.md`.

## Rules that catch first-time agents

| # | Write | Not | Why |
|---|---|---|---|
| 1 | `std.u64.MAX`, `kit.UP` (dotted paths) | `use`, `import`, `::` | No imports. Prelude (`Vec`, `Option`, `Result`, `Map`, `Set`, `Ordering`, `NotFound`, `Malformed`, `Eq`, `Ord`, `Show`, `Hash`, `Box`) resolves bare; name everything else by full dotted path. Files in `game/` share `namespace game`. |
| 2 | `let n: u64 = 0`; `n += 1` | `let mut n = 0` | `let` is mutable by default; `let mut` is rejected (`old_syntax`). |
| 3 | `bump(mut n)` at call sites; `.clone()` before `insert` if reused | `bump(n)` for `mut` param | Parameters borrow by default. Dot receiver `mut` (`xs.push(v)`) is automatic, but non-receiver `mut` arguments must repeat `mut` (`g.draw(mut p)`). `push`/`insert` move values. |
| 4 | `pub fn Pos.shift(mut p: Pos, dx: f32)` | `impl Pos { fn shift(&mut self) }` | No inherent `impl` blocks. Free methods take the type first (`Type.name`). Traits use `impl Trait for Type` with `Self` (no `pub` before `impl` or its `fn`, and omit unused `<T>`). `self` is a reserved keyword. |
| 5 | `pub const STEP: f32 = 1.0 / 60.0`; `n.to_f32()` | bare `const`, `as`, `usize`, `u32 + u64` | Every `const` needs `: Type`. Convert with `.to_u64()`, `.to_i32()`, `.to_f32()`. Integer widths never mix; indexing requires unsigned integers (`u32`/`u64`). Integer overflow, `/ 0`, and shift >= width trap (use `@overflow(wrap)` for wrapping arithmetic). |
| 6 | `.Some(7)`, `.None`, `.Playing` | `Some(7)`, `None` | Enum variants require `.Variant` or `Enum.Variant`. |
| 7 | `if o is .Some(v)` or `let .Some(v) = o else { return }` | `if let Some(v) = o` | Pattern tests use `is` or `let ... else`. |
| 8 | `@derive(Copy, Eq)` | `@derive(Clone)` | `.clone()` is built in for non-linear types. Derive `Copy` to copy by value, `Eq` for `==` / `!=` (`is .Variant` works without `Eq`). |
| 9 | `let s: str = "a"`; `s.push("b")`; `"$name ${n + 1}"` | `String`, `"a" + "b"` | Strings are `str`. Interpolate `"$x"` or `"${expr}"` (`"$p.x"` means `p` then literal `".x"`). Append with `.push(...)`. |
| 10 | `pub fn f(n: i64) -> u64 fails { Bad }` | `fn f() fails { Bad } -> u64` | Return type `-> U` always comes before `needs { ... }` and `fails { ... }`. |
| 11 | Report state in `numbers`, inspect with `orc play --watch` | `std.io.println`, `std.sys.Stdio` | Game exports cannot use `std.sys.Stdio` (`caps: []`). Use `dbg(x)` only inside `game/*_tests.blood` (bind with `let _ = dbg(x)` if last line). |
| 12 | `fail Bad {}`, `f()?`, `f() ?? 0`, `try { f()? } catch { Bad {} => 0 }` | `throw` | Typed errors use `fail`, `?`, `??`, and `try { ... } catch { ... }`. |
| 13 | `xs.len()`, `for x in xs`, `for x in mut xs`, `m.get_view(k)`, `m.keys_view()`, `m.for_each { k, v => ... }` | `.iter()`, `m["k"]`, `for k in m`, `std.bytes.Writer` | `v.get(i)?` and `m.get(k)?` clone and fail `NotFound`; prefer `get_view` (`Option<view T>`) or `v[i]`. Do not mutate `xs` itself inside `for x in mut xs`. Use `Vec.new<u8>()` with `.push(v)` instead of removed `std.bytes.Writer`. |
| 14 | `xs.retain { c => !c.hit }`; `if (xs.any { x => x > 0 })` | `\|x\|`, unparenthesized header closures, capturing `let` closures | Closures use `{ x => body }` and `A -> B`. Parenthesize brace closures and struct literals inside `if`, `while`, `for`, `match` headers. Stored `let f: fn(A) -> B = ...` cannot capture; write a `priv fn` helper beside the function instead (especially in mesh builders). |
| 15 | `enum`, `<T: Trait>`, `a.plus(b)` | `dyn Trait`, `+` on structs | No trait objects and no arithmetic operator overloading on structs. |
| 16 | `loop (i: u64 = 0) { if i >= n { break i }; continue(i + 1) }` | `recur(...)` | Stateful loops use `continue(...)`; every loop needs a `break` or `return` path, and every branch ends in `continue(...)`, `break`, or `return`. |
| 17 | `let a = kit.about(..).model(..)`, then `a = a.model(..)` every ~200 calls | one chain of more than some 500 calls | Blood stops at `nesting exceeds maximum resolve depth`. |
| 18 | `a is .Left { FULL: FULL }` | `a is .Left { FULL }` | A bare name in a pattern's braces is always a new name, also when a `const` has it: the test is then always true, and nothing tells you. |

## Quick patterns for ORC BLOOD games

### Unit tests (`game/*_tests.blood`)
Compare two values directly so failures print both sides, and write one `test` per case instead of a loop:

```blood
test "reaches goal in three steps" {
    let g = Play.start(1, 1)
    assert g.coins.len() == 3
}
```

### Mesh index helpers
Do not put a capturing closure in a `let` inside a mesh builder; declare a `priv fn` beside it:

```blood
priv fn at(first: u32, wide: u64, row: u64, col: u64) -> u32 {
    first + (row * wide + col).to_u32()
}
```

### Reading `kit` signatures
When unsure of a field or method on `kit.Picture`, `kit.Thing`, `kit.Walker`, `kit.Follow`, `kit.Actor`, `kit.Sound`, or `kit.Words`, check live before writing:

```sh
orc blood map --sig 'kit.*'
orc blood show --docs kit.Picture
```
