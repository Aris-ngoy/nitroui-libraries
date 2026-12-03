/**
 * Theme and CSS variable declarations live in `./global.css`.
 *
 * Once `nitro-ui-cli` ships bundler plugin support (`margelo/nitro-ui#927`), add
 * `"bundler": { "plugins": ["nitrowind/plugin"] }` to `app.json`, replace this file
 * with `import css from './global.css'` in `src/index.tsx`, and let `nitrowind/plugin`
 * generate `nitrowind.d.ts` automatically.
 *
 * Until then (`nitro-ui-cli@0.2.1`), `globalCSS` mirrors `./global.css` for runtime
 * parsing via `configure({ css: globalCSS })` (verified in sync by `example-css.test.ts`).
 */
declare module 'nitrowind' {
  interface NitroWindThemes {
    premium: true
    ocean: true
  }
  interface NitroWindVariables {
    '--color-primary': string
    '--brand': string
    '--surface': string
    '--surface-border': string
    '--ink': string
    '--accent-alias': string
    '--alpha-tint': string
    '--radius-card': string
    '--radius-chip': string
    '--heading-size': string
    '--card-border-w': string
  }
}

export const globalCSS = `@import 'tailwindcss';
@import 'nitrowind';

@theme {
  --color-primary: #4f46e5;
  --radius-card: 16px;
  --radius-chip: 10px;
}

@layer theme {
  :root {
    --brand: #4f46e5;
    --surface: #ffffff;
    --surface-border: #e4e4e7;
    --ink: #18181b;
    --accent-alias: var(--brand);
    --alpha-tint: 0.2;
    --heading-size: 18px;
    --card-border-w: 2px;

    @variant dark {
      --brand: #818cf8;
      --surface: #18181b;
      --surface-border: #27272a;
      --ink: #fafafa;
    }

    @variant premium {
      color-scheme: dark;
      --brand: #f59e0b;
      --surface: #1c1917;
      --surface-border: #44403c;
      --ink: #fef3c7;
    }

    @variant ocean {
      color-scheme: light;
      --brand: #0d9488;
      --surface: #f0fdfa;
      --surface-border: #99f6e4;
      --ink: #134e4a;
    }
  }
}
`
