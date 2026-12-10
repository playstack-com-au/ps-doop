# Brand files

Playstack Canvas reads its faces and mark from here.

- `fonts/FKGrotesk-Regular.woff2`, `fonts/FKGrotesk-Medium.woff2`: text (FK Grotesk).
- `fonts/Binnenland-Regular.woff2`: labels, set in capitals (Binnenland).
- `mark.svg`: the placeholder P used for the favicon until the real logo is dropped in. The app
  draws the same placeholder in `src/components/Logo.tsx`; replace both when the SVG lands.

Trial font files are fine. Until a file is here the stacks in `src/styles.css` fall through to Inter.
