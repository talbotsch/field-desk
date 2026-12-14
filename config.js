// Field Desk settings. This file is safe to publish: an OAuth client ID is not a secret.
window.FIELD_DESK_CONFIG = {
  // Paste the Web client ID from Google Cloud (ends in .apps.googleusercontent.com).
  // Leave empty to run Field Desk without Drive.
  googleClientId: '',
  // Optional: the Google account to suggest at sign-in, e.g. 'you@gmail.com'.
  loginHint: '',
  // Name of the folder created at the top of your Drive.
  driveFolderName: 'Field Desk',
  // false: photos over 1.5 MB or 2400 px are saved as a 2400 px JPEG. true: keep originals.
  keepFullPhotos: false
}
