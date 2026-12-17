const versionElement = document.getElementById("version");
if (versionElement !== null) {
  versionElement.textContent = chrome.runtime.getManifest().version;
}
