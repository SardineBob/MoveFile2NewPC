const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { executeRobocopy, cancelRobocopy, calculateFolderSize, getDiskSpace } = require('./fileTransfer');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile('index.html');

  // 開發時打開開發者工具
  // mainWindow.webContents.openDevTools();
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// 選擇來源資料夾（支援多選）
ipcMain.handle('select-source-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'multiSelections']
  });

  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths; // 返回陣列而非單一路徑
  }
  return null;
});

// 選擇目標資料夾
ipcMain.handle('select-destination-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });

  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths[0];
  }
  return null;
});

// 開始移動檔案
ipcMain.handle('start-transfer', async (event, { sources, destination, moveFiles }) => {
  try {
    const result = await executeRobocopy(sources, destination, moveFiles, (progress) => {
      // 發送進度更新到前端
      mainWindow.webContents.send('transfer-progress', progress);
    });
    return result;
  } catch (error) {
    throw error;
  }
});

// 取消移動
ipcMain.handle('cancel-transfer', async () => {
  try {
    await cancelRobocopy();
    return { success: true };
  } catch (error) {
    throw error;
  }
});

// 計算資料夾大小
ipcMain.handle('calculate-folder-size', async (event, folderPath) => {
  try {
    const sizeInfo = await calculateFolderSize(folderPath);
    return sizeInfo;
  } catch (error) {
    throw error;
  }
});

// 取得磁碟空間
ipcMain.handle('get-disk-space', async (event, drivePath) => {
  try {
    const spaceInfo = await getDiskSpace(drivePath);
    return spaceInfo;
  } catch (error) {
    throw error;
  }
});
