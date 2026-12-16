// The toolbar button opens the side panel. Opening it also grants access to the current tab.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((error: unknown) => {
  console.error('[unlighthouse] could not set the side panel behavior', error)
})
