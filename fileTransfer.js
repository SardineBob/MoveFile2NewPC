const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs').promises;
const fsSync = require('fs');

let currentProcess = null;

/**
 * 使用 Robocopy 移動或複製檔案
 * @param {string|string[]} sources - 來源資料夾路徑或路徑陣列
 * @param {string} destination - 目標資料夾路徑
 * @param {boolean} moveFiles - true=移動檔案，false=複製檔案
 * @param {function} progressCallback - 進度回調函數
 * @returns {Promise<object>} 執行結果
 */
function executeRobocopy(sources, destination, moveFiles, progressCallback) {
  return new Promise(async (resolve, reject) => {
    // 將 sources 統一轉換為陣列
    const sourceArray = Array.isArray(sources) ? sources : [sources];

    // 如果有多個來源，逐一處理
    if (sourceArray.length > 1) {
      try {
        const results = await executeMultipleRobocopy(sourceArray, destination, moveFiles, progressCallback);
        resolve(results);
      } catch (error) {
        reject(error);
      }
      return;
    }

    // 單一來源的處理邏輯
    const source = sourceArray[0];
    const result = await executeSingleRobocopy(source, destination, moveFiles, progressCallback);
    resolve(result);
  });
}

/**
 * 執行單一來源的 Robocopy
 */
function executeSingleRobocopy(source, destination, moveFiles, progressCallback) {
  return new Promise((resolve, reject) => {
    // Robocopy 參數說明：
    // /E - 複製子目錄，包括空目錄
    // /COPYALL - 複製所有檔案資訊（屬性、時間戳記、安全性等）
    // /MOVE - 移動檔案（複製後刪除來源）
    // /MOV - 移動檔案，但保留目錄結構
    // /R:3 - 重試次數為 3
    // /W:5 - 重試等待時間 5 秒
    // /NP - 不顯示百分比進度
    // /NDL - 不記錄目錄清單
    // /NFL - 不記錄檔案清單
    // /TEE - 輸出到控制台和日誌檔
    // /BYTES - 以 bytes 顯示大小
    // /MT:8 - 多執行緒，使用 8 個執行緒（加速傳輸）

    // 取得來源資料夾名稱並建立對應的目標路徑
    const sourceFolderName = path.basename(source);
    const targetPath = path.join(destination, sourceFolderName);

    // 確保目標資料夾存在
    if (!fsSync.existsSync(targetPath)) {
      fsSync.mkdirSync(targetPath, { recursive: true });
    }

    const args = [
      source,
      targetPath,     // 使用包含來源資料夾名稱的目標路徑
      '/E',           // 複製所有子目錄（包括空目錄）
      '/COPYALL',     // 複製所有檔案資訊
      '/R:3',         // 重試 3 次
      '/W:5',         // 等待 5 秒
      '/MT:8',        // 使用 8 個執行緒加速
      '/BYTES',       // 以 bytes 顯示
      '/NP',          // 不顯示百分比
      '/V'            // 詳細輸出
    ];

    // 如果是移動模式，加入 /MOVE 參數
    if (moveFiles) {
      args.push('/MOVE');
    }

    console.log('Executing Robocopy:', 'robocopy', args.join(' '));

    // 使用 cmd 執行並設定 UTF-8 編碼
    currentProcess = spawn('cmd', ['/c', 'chcp 65001 >nul && robocopy', ...args], {
      windowsHide: true,
      shell: true
    });

    let output = '';
    let errorOutput = '';
    let stats = {
      totalFiles: 0,
      copiedFiles: 0,
      totalBytes: 0,
      copiedBytes: 0,
      currentFile: '',
      speed: 0
    };

    // 處理標準輸出
    currentProcess.stdout.on('data', (data) => {
      const text = data.toString('utf8');
      output += text;

      // 解析輸出以獲取進度資訊
      const lines = text.split('\n');
      lines.forEach(line => {
        // 跳過包含亂碼或不必要的行
        const trimmedLine = line.trim();

        // 解析檔案路徑（只處理包含反斜線且看起來像路徑的行）
        if (trimmedLine.includes('\\') && !trimmedLine.includes('ROBOCOPY') && trimmedLine.length > 10) {
          // 提取檔案路徑
          const pathMatch = trimmedLine.match(/([A-Z]:\\[^<>:"|?*]+)/i);
          if (pathMatch) {
            stats.currentFile = pathMatch[1];
          }
        }

        // 解析統計資訊 - 使用更精確的正則表達式
        // 格式: "Files : 123 456 789 0" (總數 已複製 略過 失敗)
        const filesMatch = trimmedLine.match(/Files\s*:\s*(\d+)\s+(\d+)/i);
        if (filesMatch) {
          const totalFiles = parseInt(filesMatch[1]);
          const copiedFiles = parseInt(filesMatch[2]);
          if (totalFiles > 0) {
            stats.totalFiles = totalFiles;
            stats.copiedFiles = copiedFiles;
          }
        }

        // 格式: "Bytes : 1.5 g" 或 "Bytes : 1234567890"
        const bytesMatch = trimmedLine.match(/Bytes\s*:\s*([\d.]+)\s*([kmgt])?/i);
        if (bytesMatch) {
          const value = parseFloat(bytesMatch[1]);
          const unit = bytesMatch[2] ? bytesMatch[2].toLowerCase() : '';

          // 轉換為人類可讀格式
          if (unit === 'g') {
            stats.totalBytes = `${value.toFixed(2)} GB`;
          } else if (unit === 'm') {
            stats.totalBytes = `${value.toFixed(2)} MB`;
          } else if (unit === 'k') {
            stats.totalBytes = `${value.toFixed(2)} KB`;
          } else if (value > 0) {
            stats.totalBytes = formatBytes(value);
          }
        }

      });

      // 發送進度更新（不包含原始輸出以避免亂碼）
      if (progressCallback) {
        progressCallback({
          ...stats,
          status: 'processing',
          currentFile: stats.currentFile || '準備中...',
          totalFiles: stats.totalFiles || 0,
          copiedFiles: stats.copiedFiles || 0,
          totalBytes: stats.totalBytes || '0'
        });
      }
    });

    // 處理錯誤輸出
    currentProcess.stderr.on('data', (data) => {
      errorOutput += data.toString('utf8');
    });

    // 處理完成
    currentProcess.on('close', (code) => {
      currentProcess = null;

      // Robocopy 的退出碼說明：
      // 0 = 沒有檔案被複製
      // 1 = 所有檔案複製成功
      // 2 = 有額外的檔案或目錄
      // 4 = 有不匹配的檔案或目錄
      // 8 = 有複製失敗的檔案
      // 16 = 嚴重錯誤

      if (code >= 8) {
        reject({
          success: false,
          code: code,
          message: '檔案傳輸過程中發生錯誤',
          output: output,
          error: errorOutput
        });
      } else {
        // 解析最終統計資訊
        const finalStats = parseFinalStats(output);

        resolve({
          success: true,
          code: code,
          message: code === 0 ? '沒有檔案需要傳輸' : '傳輸完成',
          stats: finalStats,
          output: output
        });
      }
    });

    // 處理錯誤
    currentProcess.on('error', (error) => {
      currentProcess = null;
      reject({
        success: false,
        message: '無法執行 Robocopy',
        error: error.message
      });
    });
  });
}

/**
 * 執行多個來源的 Robocopy 操作
 * @param {string[]} sources - 來源資料夾路徑陣列
 * @param {string} destination - 目標資料夾路徑
 * @param {boolean} moveFiles - true=移動檔案，false=複製檔案
 * @param {function} progressCallback - 進度回調函數
 * @returns {Promise<object>} 執行結果
 */
async function executeMultipleRobocopy(sources, destination, moveFiles, progressCallback) {
  const allResults = [];
  let totalSuccess = 0;
  let totalFailed = 0;

  for (let i = 0; i < sources.length; i++) {
    const source = sources[i];
    const sourceName = path.basename(source);

    if (progressCallback) {
      progressCallback({
        status: 'processing',
        currentSource: `${i + 1}/${sources.length}`,
        currentFile: `正在處理: ${sourceName}`,
        rawOutput: `\n開始傳輸 (${i + 1}/${sources.length}): ${source}\n`
      });
    }

    try {
      // 執行單一來源的 Robocopy
      const result = await executeSingleRobocopy(source, destination, moveFiles, progressCallback);
      allResults.push({
        source,
        ...result
      });

      if (result.success) {
        totalSuccess++;
      } else {
        totalFailed++;
      }
    } catch (error) {
      totalFailed++;
      allResults.push({
        source,
        success: false,
        message: error.message || '傳輸失敗',
        error: error
      });
    }
  }

  // 彙總所有結果
  const aggregatedStats = {
    dirs: { total: 0, copied: 0, skipped: 0, failed: 0 },
    files: { total: 0, copied: 0, skipped: 0, failed: 0 },
    bytes: { total: 0, copied: 0, skipped: 0, failed: 0 }
  };

  allResults.forEach(result => {
    if (result.stats) {
      aggregatedStats.dirs.total += result.stats.dirs.total || 0;
      aggregatedStats.dirs.copied += result.stats.dirs.copied || 0;
      aggregatedStats.dirs.skipped += result.stats.dirs.skipped || 0;
      aggregatedStats.dirs.failed += result.stats.dirs.failed || 0;

      aggregatedStats.files.total += result.stats.files.total || 0;
      aggregatedStats.files.copied += result.stats.files.copied || 0;
      aggregatedStats.files.skipped += result.stats.files.skipped || 0;
      aggregatedStats.files.failed += result.stats.files.failed || 0;
    }
  });

  return {
    success: totalFailed === 0,
    message: `完成 ${sources.length} 個資料夾的傳輸：成功 ${totalSuccess} 個，失敗 ${totalFailed} 個`,
    totalSources: sources.length,
    successCount: totalSuccess,
    failedCount: totalFailed,
    stats: aggregatedStats,
    detailedResults: allResults
  };
}

/**
 * 取消當前的 Robocopy 操作
 */
function cancelRobocopy() {
  return new Promise((resolve, reject) => {
    if (currentProcess) {
      currentProcess.kill();
      currentProcess = null;
      resolve({ success: true, message: '已取消傳輸' });
    } else {
      reject({ success: false, message: '沒有正在執行的傳輸' });
    }
  });
}

/**
 * 解析 Robocopy 最終統計資訊
 */
function parseFinalStats(output) {
  const stats = {
    dirs: { total: 0, copied: 0, skipped: 0, failed: 0 },
    files: { total: 0, copied: 0, skipped: 0, failed: 0 },
    bytes: { total: '0', copied: '0', skipped: '0', failed: '0' },
    times: { total: '0:00:00', copied: '0:00:00' },
    speed: '0 Bytes/sec'
  };

  const lines = output.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    // 解析目錄統計
    if (line.includes('Dirs :')) {
      const match = line.match(/Dirs\s*:\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/);
      if (match) {
        stats.dirs = {
          total: parseInt(match[1]),
          copied: parseInt(match[2]),
          skipped: parseInt(match[3]),
          failed: parseInt(match[4])
        };
      }
    }

    // 解析檔案統計
    if (line.includes('Files :')) {
      const match = line.match(/Files\s*:\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/);
      if (match) {
        stats.files = {
          total: parseInt(match[1]),
          copied: parseInt(match[2]),
          skipped: parseInt(match[3]),
          failed: parseInt(match[4])
        };
      }
    }

    // 解析位元組統計
    if (line.includes('Bytes :')) {
      const match = line.match(/Bytes\s*:\s*([\d.]+\s*[a-z]?)\s+([\d.]+\s*[a-z]?)\s+([\d.]+\s*[a-z]?)\s+([\d.]+\s*[a-z]?)/i);
      if (match) {
        stats.bytes = {
          total: match[1],
          copied: match[2],
          skipped: match[3],
          failed: match[4]
        };
      }
    }

    // 解析速度
    if (line.includes('Speed :')) {
      const match = line.match(/Speed\s*:.*?([\d.]+\s*\w+\/\w+)/i);
      if (match) {
        stats.speed = match[1];
      }
    }
  }

  return stats;
}

/**
 * 計算資料夾大小
 * @param {string} folderPath - 資料夾路徑
 * @returns {Promise<object>} 包含總大小和檔案數量的物件
 */
async function calculateFolderSize(folderPath) {
  let totalSize = 0;
  let fileCount = 0;
  let folderCount = 0;

  async function scanDirectory(dirPath) {
    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = path.join(dirPath, entry.name);

        try {
          if (entry.isDirectory()) {
            folderCount++;
            await scanDirectory(fullPath);
          } else if (entry.isFile()) {
            fileCount++;
            const stats = await fs.stat(fullPath);
            totalSize += stats.size;
          }
        } catch (err) {
          // 忽略無法訪問的檔案/資料夾（如權限問題）
          console.warn(`無法訪問: ${fullPath}`, err.message);
        }
      }
    } catch (err) {
      console.error(`無法讀取目錄: ${dirPath}`, err.message);
    }
  }

  await scanDirectory(folderPath);

  return {
    totalSize,
    fileCount,
    folderCount,
    formattedSize: formatBytes(totalSize)
  };
}

/**
 * 取得磁碟可用空間（Windows）
 * @param {string} drivePath - 磁碟路徑（如 "C:\" 或包含路徑的任何檔案路徑）
 * @returns {Promise<object>} 包含總容量、可用空間等資訊
 */
function getDiskSpace(drivePath) {
  return new Promise((resolve, reject) => {
    // 提取磁碟機代號（只取第一個字母）
    const driveLetter = drivePath.substring(0, 1).toUpperCase(); // 例如 "C"

    // 使用 PowerShell 查詢磁碟空間（更可靠且支援新版 Windows）
    // 使用單引號避免 $ 符號被解析
    const psScript = `Get-PSDrive -Name ${driveLetter} | Select-Object @{N='Free';E={$_.Free}},@{N='Used';E={$_.Used}} | ConvertTo-Json`;

    const child = spawn('powershell', ['-NoProfile', '-Command', psScript], {
      windowsHide: true
    });

    let output = '';
    let errorOutput = '';

    child.stdout.on('data', (data) => {
      output += data.toString();
    });

    child.stderr.on('data', (data) => {
      errorOutput += data.toString();
    });

    child.on('close', (code) => {
      if (code !== 0) {
        console.error('PowerShell 錯誤:', errorOutput);
        reject(new Error('無法取得磁碟空間資訊'));
        return;
      }

      try {
        // 解析 JSON 輸出
        const data = JSON.parse(output.trim());
        const freeSpace = parseInt(data.Free);
        const usedSpace = parseInt(data.Used);
        const totalSpace = freeSpace + usedSpace;

        resolve({
          total: totalSpace,
          free: freeSpace,
          used: usedSpace,
          formattedTotal: formatBytes(totalSpace),
          formattedFree: formatBytes(freeSpace),
          formattedUsed: formatBytes(usedSpace),
          percentUsed: ((usedSpace / totalSpace) * 100).toFixed(2)
        });
      } catch (err) {
        console.error('解析錯誤:', err.message);
        console.error('輸出內容:', output);
        reject(new Error('無法解析磁碟空間資訊'));
      }
    });

    child.on('error', (err) => {
      reject(err);
    });
  });
}

/**
 * 格式化位元組數為人類可讀格式
 * @param {number} bytes - 位元組數
 * @param {number} decimals - 小數位數
 * @returns {string} 格式化後的字串
 */
function formatBytes(bytes, decimals = 2) {
  if (bytes === 0) return '0 Bytes';

  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB'];

  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

/**
 * 解析位元組字串為數字（處理 Robocopy 輸出的格式）
 * @param {string} bytesStr - 位元組字串（如 "1.5 g" 或 "150000000"）
 * @returns {number} 位元組數
 */
function parseBytes(bytesStr) {
  if (!bytesStr) return 0;

  const str = bytesStr.toString().trim().toLowerCase();
  const match = str.match(/([\d.]+)\s*([kmgt])?/i);

  if (!match) return 0;

  const value = parseFloat(match[1]);
  const unit = match[2];

  const multipliers = {
    'k': 1024,
    'm': 1024 * 1024,
    'g': 1024 * 1024 * 1024,
    't': 1024 * 1024 * 1024 * 1024
  };

  return unit ? Math.floor(value * multipliers[unit]) : value;
}

module.exports = {
  executeRobocopy,
  cancelRobocopy,
  calculateFolderSize,
  getDiskSpace,
  formatBytes,
  parseBytes
};
