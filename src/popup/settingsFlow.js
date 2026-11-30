import { safeErrorMessage } from '../utils/errors.js';
/**
 * popup/settingsFlow.js
 * =====================
 * Handles Settings persistence and the Drive folder browser.
 */

import { getAuthToken } from '../auth/getAuthToken.js';

export function initSettingsFlow({
  geminiKeyInput, driveFolderInput, browseDriveBtn, driveFolderPicker, saveSettingsBtn,
  onBrowseError,
}) {
  // Save immediately as the user types — prevents data loss when the popup
  // closes on tab switch before the Save button is pressed.
  geminiKeyInput.addEventListener('input', () =>
    chrome.storage.local.set({ geminiApiKey: geminiKeyInput.value.trim() })
  );
  driveFolderInput.addEventListener('input', () =>
    chrome.storage.local.set({ driveFolderId: driveFolderInput.value.trim() })
  );

  // Save button — gives visual confirmation that values are stored.
  saveSettingsBtn.addEventListener('click', async () => {
    await chrome.storage.local.set({
      geminiApiKey:  geminiKeyInput.value.trim(),
      driveFolderId: driveFolderInput.value.trim(),
    });
    saveSettingsBtn.textContent = 'Saved ✓';
    saveSettingsBtn.classList.add('btn--saved');
    setTimeout(() => {
      saveSettingsBtn.textContent = 'Save';
      saveSettingsBtn.classList.remove('btn--saved');
    }, 2000);
  });

  // Drive folder browser
  browseDriveBtn.addEventListener('click', async () => {
    browseDriveBtn.disabled = true;
    browseDriveBtn.textContent = '⏳';
    driveFolderPicker.hidden = true;

    try {
      const token = await getAuthToken();
      const folderQuery = `mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false`;
      const foldersResponse = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(folderQuery)}&fields=files(id,name)&orderBy=name&pageSize=50`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!foldersResponse.ok) throw new Error(`Drive ${foldersResponse.status}`);
      const { files } = await foldersResponse.json();

      driveFolderPicker.innerHTML = '';
      if (!files?.length) {
        const emptyOption = document.createElement('option');
        emptyOption.textContent = 'No folders found';
        emptyOption.disabled = true;
        driveFolderPicker.appendChild(emptyOption);
      } else {
        files.forEach(folder => {
          const folderOption = document.createElement('option');
          folderOption.value = folder.id;
          folderOption.textContent = folder.name;
          driveFolderPicker.appendChild(folderOption);
        });
      }
      driveFolderPicker.hidden = false;
    } catch (caughtError) {
      onBrowseError?.(`Browse failed: ${safeErrorMessage(caughtError, 'Drive browse failed')}`);
    } finally {
      browseDriveBtn.disabled = false;
      browseDriveBtn.textContent = '📁';
    }
  });

  driveFolderPicker.addEventListener('change', () => {
    const selected = driveFolderPicker.options[driveFolderPicker.selectedIndex];
    if (!selected) return;
    driveFolderInput.value = selected.value;
    driveFolderPicker.hidden = true;
    chrome.storage.local.set({ driveFolderId: selected.value });
  });
}
