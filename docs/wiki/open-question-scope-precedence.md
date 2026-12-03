# Open question: ScopedTheme inside ScopedVariables

## 2026-12-02
The #22 implementation (commit 46743dc, `Aris-ngoy/nitroui-libraries`) makes scoped variables win over a theme's values wherever the `ScopedTheme` sits. So in `<ScopedVariables --brand><ScopedTheme premium>`, the scoped `--brand` wins over the premium theme's value. Spec #15 says "closest override wins", which could be read the CSS way, where the inner theme wins. The implementer asked the user to decide. There is no answer yet.

The same report notes three other points:
- The public type `CSSVariableLookup` was removed. The package is pre-1.0.
- When a parent also re-creates its children, there is one extra render before paint. This is documented.
- The harness was run on iOS only.

## 2026-12-03, resolved (#39)
- **Decision (supersedes the `46743dc` behavior above):** On 2026-12-03 the user chose to match the CSS cascade ("closest override wins") so an inner `<ScopedTheme>` overrides an outer `<ScopedVariables>` for variables the theme defines, while variables not defined by the inner theme still inherit from the outer `<ScopedVariables>`.
- **Implementation:** Filed as [#39](https://github.com/Aris-ngoy/nitroui-libraries/issues/39), implemented on `ticket/39-scoped-theme-cascade-precedence` (`3790057`), and merged into local `main` as `1c52704` (4-layer lookup `inner -> theme -> outer -> shared`, `createThemeBoundaryScope`, `hadOwnBefore` check in `VariableRegistry.update`, 199/199 tests, docs updated in `variables.md` and `themes.md`).

Related: [Spec #15 progress](spec-15-progress.md).
