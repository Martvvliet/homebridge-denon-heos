/*
 * The sound modes that can be chosen, by the code in Denon's documents. The plugin has the same
 * codes in src/denon/soundModes.ts, and so does config.schema.json.
 */

/** On most receivers */
export const COMMON_SOUND_MODES = {
  MOVIE: 'Movie', MUSIC: 'Music', GAME: 'Game', STEREO: 'Stereo', 'MCH STEREO': 'Multi Ch Stereo',
  DIRECT: 'Direct', 'PURE DIRECT': 'Pure Direct', AUTO: 'Auto',
};
/** Effects, and modes that only some receivers have */
export const OTHER_SOUND_MODES = {
  'DOLBY DIGITAL': 'Dolby Digital', 'DTS SURROUND': 'DTS Surround', AURO3D: 'Auro 3D', AURO2DSURR: 'Auro 2D Surround',
  VIRTUAL: 'Virtual', 'ROCK ARENA': 'Rock Arena', 'JAZZ CLUB': 'Jazz Club', 'MONO MOVIE': 'Mono Movie', MATRIX: 'Matrix',
  'VIDEO GAME': 'Video Game', STANDARD: 'Standard', 'WIDE SCREEN': 'Wide Screen', 'SUPER STADIUM': 'Super Stadium',
  'CLASSIC CONCERT': 'Classic Concert', '5CH STEREO': '5 Ch Stereo', '7CH STEREO': '7 Ch Stereo',
};
