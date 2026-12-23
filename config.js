// Field Desk settings. This file is safe to publish: an OAuth client ID is not a secret.
window.FIELD_DESK_CONFIG = {
  // Paste the Web client ID from Google Cloud (ends in .apps.googleusercontent.com).
  // Leave empty to run Field Desk without Drive.
  googleClientId: '312890759282-qgp656m91r6lndmaapf7lngint3ggqt7.apps.googleusercontent.com',
  // Optional: the Google account to suggest at sign-in, e.g. 'you@gmail.com'.
  loginHint: 'talbotsch@gmail.com',
  // Name of the folder created at the top of your Drive.
  driveFolderName: 'Field Desk',
  // false: photos over 1.5 MB or 2400 px are saved as a 2400 px JPEG. true: keep originals.
  keepFullPhotos: false,
  // 'openstreetmap': new notes look up the street and neighbourhood for your location (only the coordinates are sent).
  // Typing in the Place box also searches OpenStreetMap through photon.komoot.io.
  // 'off': neither is used; the position stays on the phone and you type the place name.
  placeLookup: 'openstreetmap'
}
