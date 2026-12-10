# Playstack palette (not applied yet)

The app still wears Doop's colours. Switching to Playstack's is a change of token values only:
every component reads them through `src/styles.css`, and emails through `shared/brand.ts`.

| Token (`src/styles.css`, `:root`) | Doop now              | Playstack                                       |
| --------------------------------- | --------------------- | ----------------------------------------------- |
| `--paper`                         | `#fdfdfd`             | `#f1f0ee`                                       |
| `--canvas`                        | `#f5f5f5`             | `#e9e8e5`                                       |
| `--paper-deep`                    | `#f0f0f0`             | `#e3e2df`                                       |
| `--sub`                           | `#f7f7f7`             | `#f6f5f3`                                       |
| `--ink`                           | `#111111`             | `#0e0e0e`                                       |
| `--ink-soft`                      | `#5f5e5b`             | `#3f3d3c`                                       |
| `--ink-faint`                     | `#9c9b99`             | `#6f6c6a`                                       |
| `--ink-ghost`                     | `#b8b8b8`             | `#8a8784`                                       |
| `--line` / `--line-soft`          | `#dcdcdc` / `#ececec` | `#d3d1cd` / `#e4e2df`                           |
| `--brand`                         | `#0177d3`             | `#7c9cf4`                                       |
| `--on-brand`                      | `#ffffff`             | `#0e0e0e` (white on periwinkle is under 3:1)    |
| `--brand-ink`                     | `var(--brand)`        | `#3f5fbf` (periwinkle text is under 3:1)        |
| `--success`                       | green                 | `#dbed64` (lime: success and live signals only) |
| `--success-ink`                   | green                 | `#4a5410`                                       |

Dark theme (`.dark`): `--paper #0e0e0e`, `--surface #262524`, `--paper-deep #3f3d3c`, `--ink #f1f0ee`,
`--brand #7c9cf4`, `--brand-ink #9db4f7`, `--success #dbed64`.

Also: `shared/brand.ts` (`ink #0E0E0E`, `inkSoft #3F3D3C`, `ground #F1F0EE`, `accent #7C9CF4`), the
`.hero-wave` gradient in `src/styles.css`, and `public/brand/mark.svg` (then re-render the favicons).
