import React, { useState, useEffect } from 'react';
import './App.css';

function App() {
  const [sourceFolders, setSourceFolders] = useState([]); // 改為陣列支援多選
  const [destinationFolder, setDestinationFolder] = useState('');
  const [transferMode, setTransferMode] = useState('copy'); // 'copy' 或 'move'
  const [isTransferring, setIsTransferring] = useState(false);
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [logs, setLogs] = useState([]);

  // 容量相關狀態
  const [sourceSizeInfo, setSourceSizeInfo] = useState(null);
  const [destDiskInfo, setDestDiskInfo] = useState(null);
  const [isCalculating, setIsCalculating] = useState(false);

  useEffect(() => {
    // 監聽傳輸進度
    window.electronAPI.onTransferProgress((progressData) => {
      setProgress(progressData);
      // 不再收集日誌以避免亂碼問題
    });

    return () => {
      window.electronAPI.removeTransferProgressListener();
    };
  }, []);

  const handleSelectSource = async () => {
    const folders = await window.electronAPI.selectSourceFolder();
    if (folders && folders.length > 0) {
      setSourceFolders(folders);
      setResult(null);
      setSourceSizeInfo(null);

      // 計算所有來源資料夾的總大小
      setIsCalculating(true);
      try {
        let totalSize = 0;
        let totalFileCount = 0;
        let totalFolderCount = 0;

        for (const folder of folders) {
          const sizeInfo = await window.electronAPI.calculateFolderSize(folder);
          totalSize += sizeInfo.totalSize;
          totalFileCount += sizeInfo.fileCount;
          totalFolderCount += sizeInfo.folderCount;
        }

        setSourceSizeInfo({
          totalSize,
          fileCount: totalFileCount,
          folderCount: totalFolderCount,
          formattedSize: formatBytes(totalSize)
        });
      } catch (error) {
        console.error('計算資料夾大小失敗:', error);
      } finally {
        setIsCalculating(false);
      }
    }
  };

  // 格式化位元組數的輔助函數
  const formatBytes = (bytes, decimals = 2) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  };

  const handleSelectDestination = async () => {
    const folder = await window.electronAPI.selectDestinationFolder();
    if (folder) {
      setDestinationFolder(folder);
      setResult(null);
      setDestDiskInfo(null);

      // 取得目標磁碟空間
      try {
        const diskInfo = await window.electronAPI.getDiskSpace(folder);
        setDestDiskInfo(diskInfo);
      } catch (error) {
        console.error('取得磁碟空間失敗:', error);
      }
    }
  };

  const handleStartTransfer = async () => {
    if (!sourceFolders || sourceFolders.length === 0 || !destinationFolder) {
      alert('請選擇來源和目標資料夾');
      return;
    }

    // 檢查來源和目標是否相同
    if (sourceFolders.includes(destinationFolder)) {
      alert('來源和目標資料夾不能相同');
      return;
    }

    // 檢查磁碟空間是否足夠
    if (sourceSizeInfo && destDiskInfo) {
      if (sourceSizeInfo.totalSize > destDiskInfo.free) {
        const confirmTransfer = window.confirm(
          `警告：目標磁碟可用空間（${destDiskInfo.formattedFree}）可能不足以容納來源資料（${sourceSizeInfo.formattedSize}）。\n\n是否仍要繼續傳輸？`
        );
        if (!confirmTransfer) {
          return;
        }
      }
    }

    setIsTransferring(true);
    setProgress(null);
    setResult(null);
    setLogs([]);

    try {
      const result = await window.electronAPI.startTransfer({
        sources: sourceFolders, // 改為 sources 陣列
        destination: destinationFolder,
        moveFiles: transferMode === 'move'
      });

      setResult(result);
      setIsTransferring(false);
    } catch (error) {
      setResult({
        success: false,
        message: error.message || '傳輸失敗',
        error: error
      });
      setIsTransferring(false);
    }
  };

  const handleCancel = async () => {
    try {
      await window.electronAPI.cancelTransfer();
      setIsTransferring(false);
      setResult({ success: false, message: '已取消傳輸' });
    } catch (error) {
      console.error('取消失敗:', error);
    }
  };

  return (
    <div className="app">
      <header className="app-header">
        <h1>電腦移機 - 檔案移動系統</h1>
        <p>使用 Robocopy 快速移動檔案</p>
      </header>

      <div className="container">
        {/* 資料夾選擇區 */}
        <div className="folder-selection">
          <div className="folder-input-group">
            <label>來源資料夾（可多選）：</label>
            <div className="input-with-button">
              <div className="source-folders-display">
                {sourceFolders.length === 0 ? (
                  <span className="placeholder">點擊「選擇」按鈕選擇來源資料夾（可多選）</span>
                ) : (
                  <div className="selected-folders">
                    {sourceFolders.map((folder, index) => (
                      <div key={index} className="folder-tag">
                        <span className="folder-path">{folder}</span>
                        <button
                          className="remove-folder"
                          onClick={() => {
                            const newFolders = sourceFolders.filter((_, i) => i !== index);
                            setSourceFolders(newFolders);
                            setSourceSizeInfo(null);
                          }}
                          disabled={isTransferring}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <button onClick={handleSelectSource} disabled={isTransferring || isCalculating}>
                選擇來源
              </button>
            </div>
            {isCalculating && (
              <div className="size-info calculating">
                <span className="spinner-small"></span>
                <span>正在計算資料夾大小...</span>
              </div>
            )}
            {sourceSizeInfo && !isCalculating && (
              <div className="size-info">
                <div className="size-item">
                  <span className="size-label">總容量：</span>
                  <span className="size-value">{sourceSizeInfo.formattedSize}</span>
                </div>
                <div className="size-item">
                  <span className="size-label">檔案數：</span>
                  <span className="size-value">{sourceSizeInfo.fileCount.toLocaleString()} 個</span>
                </div>
                <div className="size-item">
                  <span className="size-label">資料夾數：</span>
                  <span className="size-value">{sourceSizeInfo.folderCount.toLocaleString()} 個</span>
                </div>
                <div className="size-item">
                  <span className="size-label">來源數量：</span>
                  <span className="size-value">{sourceFolders.length} 個資料夾</span>
                </div>
              </div>
            )}
          </div>

          <div className="folder-input-group">
            <label>目標資料夾：</label>
            <div className="input-with-button">
              <input
                type="text"
                value={destinationFolder}
                readOnly
                placeholder="點擊「選擇」按鈕選擇目標資料夾"
              />
              <button onClick={handleSelectDestination} disabled={isTransferring}>
                選擇目標
              </button>
            </div>
            {destDiskInfo && (
              <div className="size-info">
                <div className="size-item highlight-item">
                  <span className="size-label">目前剩餘空間：</span>
                  <span className="size-value highlight-free">{destDiskInfo.formattedFree}</span>
                </div>
                <div className="size-item">
                  <span className="size-label">磁碟總容量：</span>
                  <span className="size-value">{destDiskInfo.formattedTotal}</span>
                </div>
                <div className="size-item">
                  <span className="size-label">已使用容量：</span>
                  <span className="size-value">{destDiskInfo.formattedUsed} ({destDiskInfo.percentUsed}%)</span>
                </div>
                {sourceSizeInfo && (
                  <div className="size-item highlight-item">
                    <span className="size-label">傳輸後剩餘：</span>
                    <span className={`size-value ${sourceSizeInfo.totalSize > destDiskInfo.free ? 'warning' : 'success'}`}>
                      {sourceSizeInfo.totalSize <= destDiskInfo.free
                        ? `約 ${((destDiskInfo.free - sourceSizeInfo.totalSize) / (1024 * 1024 * 1024)).toFixed(2)} GB`
                        : '空間不足！'
                      }
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mode-selection">
            <label>傳輸模式：</label>
            <div className="radio-group">
              <label className="radio-label">
                <input
                  type="radio"
                  value="copy"
                  checked={transferMode === 'copy'}
                  onChange={(e) => setTransferMode(e.target.value)}
                  disabled={isTransferring}
                />
                <span>複製（保留來源檔案）</span>
              </label>
              <label className="radio-label">
                <input
                  type="radio"
                  value="move"
                  checked={transferMode === 'move'}
                  onChange={(e) => setTransferMode(e.target.value)}
                  disabled={isTransferring}
                />
                <span>移動（刪除來源檔案）</span>
              </label>
            </div>
          </div>

          <div className="action-buttons">
            {!isTransferring ? (
              <button
                className="btn-primary"
                onClick={handleStartTransfer}
                disabled={!sourceFolders || sourceFolders.length === 0 || !destinationFolder}
              >
                開始傳輸
              </button>
            ) : (
              <button
                className="btn-danger"
                onClick={handleCancel}
              >
                取消傳輸
              </button>
            )}
          </div>
        </div>

        {/* 進度顯示區 */}
        {(isTransferring || progress) && (
          <div className="progress-section">
            <h3>傳輸進度</h3>
            {progress && (
              <div className="progress-info">
                <div className="progress-item">
                  <span className="label">當前檔案：</span>
                  <span className="value">{progress.currentFile || '準備中...'}</span>
                </div>
                <div className="progress-item">
                  <span className="label">已傳輸檔案：</span>
                  <span className="value">{progress.copiedFiles || 0} / {progress.totalFiles || 0}</span>
                </div>
                <div className="progress-item">
                  <span className="label">資料量：</span>
                  <span className="value">{progress.totalBytes || '0'}</span>
                </div>

                {/* 進度條 */}
                <div className="progress-bar-container">
                  <div className="progress-bar-label">
                    <span>傳輸進度</span>
                    <span className="progress-percentage">
                      {progress.totalFiles > 0
                        ? Math.round((progress.copiedFiles || 0) / progress.totalFiles * 100)
                        : 0}%
                    </span>
                  </div>
                  <div className="progress-bar">
                    <div
                      className="progress-bar-fill"
                      style={{
                        width: progress.totalFiles > 0
                          ? `${Math.min((progress.copiedFiles || 0) / progress.totalFiles * 100, 100)}%`
                          : '0%'
                      }}
                    ></div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 結果顯示區 */}
        {result && (
          <div className={`result-section ${result.success ? 'success' : 'error'}`}>
            <h3>{result.success ? '✓ 傳輸完成' : '✗ 傳輸失敗'}</h3>
            <p>{result.message}</p>
            {result.stats && (
              <div className="stats">
                <h4>統計資訊：</h4>
                <div className="stats-grid">
                  <div className="stat-item">
                    <span className="stat-label">目錄：</span>
                    <span className="stat-value">
                      總數 {result.stats.dirs.total}，
                      已複製 {result.stats.dirs.copied}，
                      略過 {result.stats.dirs.skipped}
                    </span>
                  </div>
                  <div className="stat-item">
                    <span className="stat-label">檔案：</span>
                    <span className="stat-value">
                      總數 {result.stats.files.total}，
                      已複製 {result.stats.files.copied}，
                      略過 {result.stats.files.skipped}
                    </span>
                  </div>
                  <div className="stat-item">
                    <span className="stat-label">資料量：</span>
                    <span className="stat-value">
                      總計 {result.stats.bytes.total}，
                      已複製 {result.stats.bytes.copied}
                    </span>
                  </div>
                  <div className="stat-item">
                    <span className="stat-label">平均速度：</span>
                    <span className="stat-value">{result.stats.speed}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
