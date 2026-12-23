export const IS_FIREFOX =
  typeof chrome !== 'undefined' && chrome.runtime?.getURL?.('')?.startsWith('moz-extension://');

export const IS_SAFARI =
  typeof chrome !== 'undefined' &&
  chrome.runtime?.getURL?.('')?.startsWith('safari-web-extension://');

export const hasNotifications = typeof chrome !== 'undefined' && !!chrome.notifications;

// Firefox exposes onButtonClicked, but notifications.create throws when given `buttons`.
export const hasNotificationButtons =
  hasNotifications && !IS_FIREFOX && !!chrome.notifications.onButtonClicked;

export const hasTabGroups =
  typeof chrome !== 'undefined' && typeof chrome.tabGroups !== 'undefined';
