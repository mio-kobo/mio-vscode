# Changelog

## 0.3.2

- Add custom file icon theme (`Mio Icons`) and language icons for `.mio`, `*_test.mio` (`mio-test`), and `.mochi` files.
- Register `mio-test` (`*_test.mio`) across LSP, syntax highlighting, snippets, formatting, completion, commands, and diagnostics.
- Update the extension icon (`icon.png`) and add the Mio Language Support banner to `README.md` and `README.zh-CN.md`.
- Format LSP `documentSymbol` outlines in Scala style and refine indentation rules.

## 0.3.1

- Add context-aware native snippets for `moshi`, `aida`, `chant`, `len`, and numeric conversions.
- Complete `yobu` paths from a verified Mio Full v2.1.2 embedded catalog and cached local roots.
- Add opt-in conservative semicolon formatting on Enter and resource-scoped editing settings.
- Reject stale/closed-document diagnostics, cancel invalidated CLI checks, serialize LSP restarts, and keep local completion available during LSP startup.
- Add unit and native Extension Host editing/lifecycle tests, opt-in timing instrumentation, and bilingual documentation. Mio compiler and language semantics are unchanged.

## Unreleased

### Fixed (correctness and lifecycle)

- CLI diagnostics are no longer attached to the current file when another file
  with the same name reports them; canonical temporary paths (macOS
  `/var` → `/private/var`) and symlinked workspaces still map correctly.
- `Mio: Restart Language Server` recovers a failed or stopped server without a
  settings change or window reload.
- Deactivation waits for the language server to shut down.
- Re-enabling diagnostics in CLI fallback re-checks open saved files instead of
  leaving them empty until the next save.
- A missing Mio CLI at startup is reported once per session, not only logged.
- Test Explorer reloads every edited test file, not only the last one.
- Timeouts and cancellation settle promptly when the CLI process left children
  holding its output; on POSIX the whole process group is terminated.
- Import completion no longer offers `bunko/…` paths, which the compiler rejects.

### Added (Test Explorer)

- VS Code Test Explorer integration backed by `mio test --format=json`, with
  language-server test discovery, per-test results, skip handling, and compile
  failures reported separately from test failures.

Mio Graph: blueprint-to-source compilation.

### Added

- `.miog` graph document format (`formatVersion: 1`) with stable node, pin and
  connection IDs, plus lossless `parseGraphJson` / `serializeGraph` round
  tripping.
- UI-independent graph core in `src/graph`: model and node registry, structural
  and type validation (including type inference through connections), semantic
  analysis, a Graph IR, and a deterministic Mio source generator with a source
  map.
- Node support: `Entry` (program and function graphs), `Return`, `Constant`,
  `VariableGet`, `VariableSet`, `Add`, `Subtract`, `Multiply`, `Divide`,
  `Equal`, `NotEqual`, `GreaterThan`, `GreaterThanOrEqual`, `LessThan`,
  `LessThanOrEqual`, `And`, `Or`, `Not`, `Branch`, `Sequence`, and
  `FunctionCall`.
- Exec-connection-driven statement ordering, `moshi`/`sore` generation,
  `Sequence` pin ordering, stable `__mio_graph_N` temporaries for shared
  sub-expressions and side-effecting calls, and explicit diagnostics for cycles,
  missing returns, unreachable exec nodes, cross-branch value use, and
  repeated impure evaluation.
- `FunctionSignatureProvider` hook with `metadata.functions` declarations and
  Mio builtins; the generator never hard-codes the standard library.
- `Mio Graph: Generate Mio Source` (`mioGraph.generateSource`) for the new
  `mio-graph` language (`.miog`): compiles the active graph, writes the adjacent
  `.mio` with overwrite protection, opens it, and validates it with the
  existing `mio check` integration. Structured diagnostics are published on the
  `.miog` document.
- Extension API `generateMioGraphSource(uri, options)` for future visual
  editors.
- Unit tests for model, validation, code generation, determinism and
  serialization, plus compiler integration tests that run the real `mio check`
  and `mio run` on generated sources. Example graphs live in
  `examples/mio-graph`; see `docs/MIO_GRAPH.md`.

### Notes

- Phase 1 covers scalar data only; arrays, maps, structs, enums, nullable
  values, loops, generics and explicit conversions are rejected rather than
  emitted incorrectly.
- Branch merging and multi-graph documents are not supported yet, so a program
  graph cannot call a function graph defined in another `.miog`.

## 0.3.0 - 2026-10-18

MioCore semantic navigation.

### Added

- A unified semantic index built from the real Mio Resolver bindings and
  TypeChecker results: symbol identity, declaration and reference locations,
  lexical scopes, inferred types, function signatures, generic parameters,
  struct fields, enum variants, Bunko module imports, and line-comment
  documentation. Source ranges always stay in the original file, even when
  Bunko rewrites names to `package::name`.
- **Hover** (`textDocument/hover`) with Markdown signatures, inferred types,
  declarations, documentation, and UTF-16 ranges. Unresolved symbols return
  `null` instead of a guessed type.
- **Go to definition** (`textDocument/definition`) for variables, parameters,
  functions, struct fields, enum variants, generic symbols, and imported Bunko
  symbols across files and modules.
- **Find references** (`textDocument/references`) keyed by real symbol identity,
  with `includeDeclaration`, shadowing safety, comment/string exclusion, closure
  captures, and cross-module results.
- **Document symbols** (`textDocument/documentSymbol`) as a real hierarchy with
  functions, variables, constants, structs, fields, enums, variants, and
  selection ranges that point at the symbol name.
- **Completion** (`textDocument/completion`) from resolver scopes and resolved
  types: keywords, locals, parameters, functions, types, constants, struct
  fields, enum variants, struct-literal fields, and exported Bunko symbols.
- **Signature help** (`textDocument/signatureHelp`) with real parameter names,
  types, return types, nested calls, generics, and incomplete call expressions.
- Per-document semantic snapshots with version association, single-flight
  analysis, dependency mtime invalidation, cancellation, and bounded caches.
- Parser, Resolver, and TypeChecker tolerance for incomplete buffers: a broken
  statement no longer discards the surrounding declarations.
- Go protocol tests for every new method (Unicode/emoji/CRLF, cross-file,
  generics, closures, version changes, cancellation, concurrency, incomplete
  sources) and Extension Host tests for the real `mio lsp` process.

### Changed

- The language server now advertises exactly the implemented capabilities:
  hover, definition, references, document symbols, completion, and signature
  help. Rename, semantic tokens, and formatting remain unimplemented and are
  not advertised.
- Diagnostics and semantic navigation share one versioned analysis snapshot, so
  hover/definition never observe a different document version than the
  published diagnostics.

## 0.2.0 - 2026-10-18

MioCore language server integration.

### Added

- `vscode-languageclient@9` connection to the Mio CLI `lsp` subcommand.
- Live compiler diagnostics for open buffers, including unsaved text, with
  document versioning, incremental edits, cancellation, and UTF-16 positions.
- `mio.languageServer.enabled` and diagnostics ownership coordination: exactly
  one diagnostic source (language server or CLI fallback) is active at a time.
- Automatic fallback to `mio check --format=json` when the server is disabled,
  unavailable, or stops.
- Language server launch-option unit tests and Extension Host tests for live
  diagnostics and fallback.

### Changed

- Renamed the Marketplace display name to **Mio — Programming Language Tools**;
  the extension ID `mio-language-support` is unchanged.
- `mio.diagnostics.enabled` and `mio.diagnostics.onSave` now describe the CLI
  fallback; the language server owns diagnostics while it runs.
- Manual `Mio: Check Current File` reports that diagnostics come from the
  language server instead of starting a duplicate CLI check.

## 0.1.0 - 2026-10-18

First MVP of the VS Code extension.

### Added

- TextMate grammar for the Mio V0.5 keyword set, built-in types, functions,
  generics, structs, enums, match arms, arrays, strings, runes, comments, and
  operators.
- `language-configuration.json` with auto-closing and surrounding pairs, bracket
  matching, comment tokens, indentation rules, folding markers, and a Mio word
  pattern.
- A syntax-aware folding range provider for braces and block comments.
- Snippets for common Mio declarations and collection operations.
- `Mio: Check Current File`, `Mio: Run Current File`,
  `Mio: Build Current File`, `Mio: Show Compiler Version`, and
  `Mio: Open Output` commands.
- Safe `child_process.spawn` execution with argument arrays and no shell.
- Mio CLI discovery through `mio.executablePath` and `PATH`, with guidance when
  the CLI is missing.
- Structured diagnostics from `mio check --format=json`, UTF-8 byte offset to
  UTF-16 position mapping, save debouncing, stale-process cancellation, and
  cleanup on close.
- Temporary-package checking for unsaved buffers.
- `mio.outputDirectory` support for `mio build`, including
  `${workspaceFolder}` expansion.
- English and Chinese READMEs, a 128×128 icon derived from the Mio language
  mark, syntax preview images, and Marketplace metadata.
- Unit and VS Code Extension Host tests, including a real CLI diagnostic test
  with spaces and Chinese/Japanese path segments.

### Not included

- Language Server, semantic completion, hover types, go-to-definition, find
  references, rename, symbols, signature help, or semantic tokens.
- Debugger, test explorer, formatter, or Marketplace publication.
