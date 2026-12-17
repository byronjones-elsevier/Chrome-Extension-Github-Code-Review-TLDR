// Clicking the toolbar icon opens the settings page (manifest `action`).
chrome.action.onClicked.addListener(() => {
  void chrome.runtime.openOptionsPage();
});
