// Run from the Apps Script editor only. No credentials or farm data are accessed.
// Intentionally do not catch the exception: the editor must display Google's
// original error rather than our application's generic authorization message.
function testGoogleConnection() {
  const response = UrlFetchApp.fetch('https://www.google.com/generate_204', {
    muteHttpExceptions: true,
  });
  console.log('Google connection HTTP status: ' + response.getResponseCode());
  return response.getResponseCode();
}
