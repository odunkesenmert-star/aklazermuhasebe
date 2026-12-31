const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    getBackupStatus: () => ipcRenderer.invoke('yedek-durumu'),
    sendBackup: (data, options = {}) => ipcRenderer.invoke('veri-degisti', data, { safety: options?.safety === true }),
    manualBackup: (data) => ipcRenderer.invoke('manuel-yedek', data),
    restoreBackup: () => ipcRenderer.invoke('yedek-geri-yukle'),
    loadDBFromFile: () => ipcRenderer.invoke('db-dosyadan-yukle'),
    saveDBToFile: (data) => ipcRenderer.invoke('db-dosyaya-kaydet', data),
    savePDF: (payload) => ipcRenderer.invoke('pdf-kaydet', payload),
    sharePDFWhatsApp: (payload) => ipcRenderer.invoke('pdf-whatsapp-paylas', payload),
    openWhatsAppMessage: (payload) => ipcRenderer.invoke('whatsapp-mesaj-ac', payload),
    archiveAttachment: (payload) => ipcRenderer.invoke('belge-arsivle', payload),
    readCypnestReports: () => ipcRenderer.invoke('cypnest-pdf-sec'),
    storeCypnestReports: (names) => ipcRenderer.invoke('cypnest-pdf-sakla', names),
    openCypnestReport: (name) => ipcRenderer.invoke('cypnest-pdf-ac', name),
    saveCypnestPlates: (payload) => ipcRenderer.invoke('cypnest-dxf-klasoru', payload),
    readInbox: () => ipcRenderer.invoke('gelen-kayit-oku'),
    closeInboxFile: (name, result) => ipcRenderer.invoke('gelen-kayit-kapat', name, result),
    openAttachment: (filePath) => ipcRenderer.invoke('belge-ac', filePath),
    getAppVersion: () => ipcRenderer.invoke('app-surumu'),
    checkForUpdates: () => ipcRenderer.invoke('guncelleme-kontrol'),
    openUpdatePage: (updateURL) => ipcRenderer.invoke('guncelleme-sayfasi-ac', updateURL),
    getPathForFile: (file) => webUtils.getPathForFile(file)
});
