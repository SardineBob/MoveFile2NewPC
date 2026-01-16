const { contextBridge, ipcRenderer } = require('electron');

// 暴露安全的 API 給渲染進程
contextBridge.exposeInMainWorld('electronAPI', {
  // 選擇來源資料夾
  selectSourceFolder: () => ipcRenderer.invoke('select-source-folder'),

  // 選擇目標資料夾
  selectDestinationFolder: () => ipcRenderer.invoke('select-destination-folder'),

  // 開始傳輸
  startTransfer: (options) => ipcRenderer.invoke('start-transfer', options),

  // 取消傳輸
  cancelTransfer: () => ipcRenderer.invoke('cancel-transfer'),

  // 監聽傳輸進度
  onTransferProgress: (callback) => {
    ipcRenderer.on('transfer-progress', (event, progress) => {
      callback(progress);
    });
  },

  // 移除進度監聽器
  removeTransferProgressListener: () => {
    ipcRenderer.removeAllListeners('transfer-progress');
  },

  // 計算資料夾大小
  calculateFolderSize: (folderPath) => ipcRenderer.invoke('calculate-folder-size', folderPath),

  // 取得磁碟空間
  getDiskSpace: (drivePath) => ipcRenderer.invoke('get-disk-space', drivePath)
});
