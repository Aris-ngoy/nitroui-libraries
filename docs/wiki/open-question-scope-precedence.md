# Open question: ScopedTheme inside ScopedVariables

## 2026-12-02
The #22 implementation (commit 46743dc, `Aris-ngoy/nitroui-libraries`) makes scoped variables win over a theme's values wherever the `ScopedTheme` sits. So in `<ScopedVariables --brand><ScopedTheme premium>`, the scoped `--brand` wins over the premium theme's value. Spec #15 says "closest override wins", which could be read the CSS way, where the inner theme wins. The implementer asked the user to decide. There is no answer yet.

The same report notes three other points:
- The public type `CSSVariableLookup` was removed. The package is pre-1.0.
- When a parent also re-creates its children, there is one extra render before paint. This is documented.
- The harness was run on iOS only.

Related: [Spec #15 progress](spec-15-progress.md).
