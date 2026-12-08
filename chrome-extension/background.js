// Service Worker (Manifest V3) — gerencia badge, janela do gravador e atalhos globais.

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (message.type === 'SET_RECORDING_STATE') {
      const { state, recorderTabId } = message;
      await chrome.storage.local.set({
        recordingState: state,
        recorderTabId: recorderTabId ?? sender.tab?.id ?? null,
      });

      if (state === 'recording') {
        await chrome.action.setBadgeText({ text: 'REC' });
        await chrome.action.setBadgeBackgroundColor({ color: '#e11d48' });
      } else if (state === 'paused') {
        await chrome.action.setBadgeText({ text: 'II' });
        await chrome.action.setBadgeBackgroundColor({ color: '#d97706' });
      } else if (state === 'uploading') {
        await chrome.action.setBadgeText({ text: 'UP' });
        await chrome.action.setBadgeBackgroundColor({ color: '#2563eb' });
      } else {
        await chrome.action.setBadgeText({ text: '' });
      }

      sendResponse({ ok: true });
      return;
    }

    if (message.type === 'OPEN_RECORDER_WINDOW') {
      const { recorderTabId, recordingState } = await chrome.storage.local.get([
        'recorderTabId',
        'recordingState',
      ]);

      if (recorderTabId && (recordingState === 'recording' || recordingState === 'paused')) {
        try {
          const tab = await chrome.tabs.get(recorderTabId);
          await chrome.windows.update(tab.windowId, { focused: true });
          sendResponse({ ok: true, reused: true });
          return;
        } catch {
          // Janela não existe mais, cria nova abaixo
        }
      }

      const win = await chrome.windows.create({
        url: chrome.runtime.getURL('recorder.html'),
        type: 'popup',
        width: 460,
        height: 620,
        focused: true,
      });

      const tabId = win.tabs?.[0]?.id ?? null;
      await chrome.storage.local.set({ recorderTabId: tabId });
      sendResponse({ ok: true, tabId });
      return;
    }

    sendResponse({ ok: false });
  })();
  return true;
});

chrome.commands.onCommand.addListener(async (command) => {
  const { recorderTabId } = await chrome.storage.local.get('recorderTabId');
  if (!recorderTabId) return;

  try {
    await chrome.tabs.sendMessage(recorderTabId, { type: 'COMMAND', command });
  } catch {
    // Aba do gravador já foi fechada
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { recorderTabId } = await chrome.storage.local.get('recorderTabId');
  if (tabId === recorderTabId) {
    await chrome.storage.local.set({ recordingState: 'idle', recorderTabId: null });
    await chrome.action.setBadgeText({ text: '' });
  }
});
