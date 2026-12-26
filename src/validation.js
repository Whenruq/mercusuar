// Plain language guidance for SmartSpectra validationStatus codes.
// Code meanings come from the ValidationCode table in the installed
// @smartspectra/node-sdk type definitions (js/index.d.ts). Unknown codes
// are reported honestly with their raw value, never guessed.

const GUIDANCE = {
  0: 'Signal looks good. Keep breathing slowly.',
  1: 'No face found. Sit in front of the camera so your face and chest are visible.',
  2: 'More than one face found. Only the keeper should be in frame.',
  3: 'Your face is off centre. Move toward the middle of the camera view.',
  4: 'Face size is out of range. Adjust your distance from the camera.',
  5: 'Too dark. Add light in front of your face, not behind you.',
  6: 'Too bright. Soften the light or turn away from the glare.',
  7: 'Chest not visible. Sit back a little so your chest is in frame too.',
  10: 'Camera is still tuning. Hold still for a moment.',
  11: 'Frame rate is too low. Close other heavy apps or tabs.',
  12: 'Too much motion. Settle into a comfortable still position.',
  13: 'Face is too close. Move back from the camera.',
  14: 'Face is too far. Move closer to the camera.',
  15: 'Face is too high in frame. Lower the camera or sit lower.',
  16: 'Face is too low in frame. Raise the camera or sit higher.',
  17: 'Face is not facing forward. Look toward the camera.',
};

export function validationGuidance(code, hint = '') {
  const known = GUIDANCE[code];
  if (known) return hint ? `${known} (${hint})` : known;
  return hint
    ? `SDK guidance code ${code}: ${hint}`
    : `SDK guidance code ${code}. Adjust your position or lighting and watch the signal panel.`;
}

export function isValidationOk(code) {
  return code === 0;
}
