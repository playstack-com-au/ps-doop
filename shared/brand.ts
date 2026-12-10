/**
 * Who the product is: the one place its name is written, for the server (email, page
 * titles) and the browser alike. The palette here is for what cannot read the theme's
 * custom properties (an email, a manifest); everything in the app uses the tokens in
 * `src/styles.css`, which carry the same values.
 */
export const BRAND = {
  /** the product */
  name: 'Playstack Canvas',
  /** who runs it, and who a client asks for access */
  company: 'Playstack',
  ink: '#111111',
  inkSoft: '#5F5E5B',
  ground: '#FDFDFD',
  surface: '#FFFFFF',
  accent: '#0177D3',
} as const
