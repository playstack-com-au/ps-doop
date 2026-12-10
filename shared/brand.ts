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
  ink: '#0E0E0E',
  inkSoft: '#3F3D3C',
  ground: '#F1F0EE',
  surface: '#FFFFFF',
  accent: '#7C9CF4',
} as const
