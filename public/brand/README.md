# Brand files

Playstack Canvas reads its faces and mark from here.

- `fonts/FKGrotesk-Regular.woff2`, `fonts/FKGrotesk-Medium.woff2`: text (FK Grotesk).
- `fonts/Binnenland-Regular.woff2`: labels, set in capitals (Binnenland).
- `mark.svg`: Playstack's PLY mark on its black tile, the favicon. The app draws the same tile
  (`Logo`) and the bare mark (`PlyMark`) in `src/components/Logo.tsx`, from the brand's own paths. The
  agent keeps the P with its dot (`DoopMark`) as its inline glyph, since the PLY mark is never set
  beside words.

Trial font files are fine. Until a file is here the stacks in `src/styles.css` fall through to Inter.
