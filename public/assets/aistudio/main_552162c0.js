const { app, BrowserWindow, ipcMain } = require('electron');
const WebSocket = require('ws');
const http = require('http');
const fs = require('fs');
const path = require('path');

let mainWindow = null;
let wss = null;
let extensionSocket = null;
let lastLogTime = 0;

// Tiny HTTP server so the app runs on http://localhost (YouTube embeds reject file:// origins)
function startServer() {
  const server = http.createServer((req, res) => {
    let filePath = path.join(__dirname, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(data);
    });
  });
  server.listen(3000, () => {
    console.log('HTTP server on http://localhost:3000');
  });
  return server;
}

function createWindow () {
  mainWindow = new BrowserWindow({
    width: 2560,
    height: 1440,
    minWidth: 1280,
    minHeight: 720,
    show: false,
    backgroundColor: '#000000',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
  });

  mainWindow.loadURL('http://localhost:3000');
}

// Start WebSocket server for browser extension to connect
function startWebSocketServer() {
  wss = new WebSocket.Server({ port: 8765 });

  console.log('WebSocket server started on ws://localhost:8765');

  wss.on('connection', (ws) => {
    console.log('Browser extension connected!');
    extensionSocket = ws;

    ws.on('message', (message) => {
      try {
        const data = JSON.parse(message);
        // Throttle console logging so the 60fps ambilight stream doesn't flood the terminal
        const now = Date.now();
        if (now - lastLogTime > 1000) {
          console.log('Received from extension:', data);
          lastLogTime = now;
        }

        // Forward to renderer (UI)
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('youtube-update', data);
        }

        // Video-frame ambilight colors → separate channel so UI can react
        if (data.ambient && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('ambient-update', data.ambient);
        }
        // Thumbnail accent color (album art) → drives the UI theme
        if (data.thumbColor && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('thumb-color', data.thumbColor);
        }
      } catch (e) {
        console.error('Failed to parse message:', e);
      }
    });

    ws.on('close', () => {
      console.log('Browser extension disconnected');
      extensionSocket = null;
    });
  });
}

// Handle control commands from the UI (play, pause, skip, volume, video mode toggle)
ipcMain.on('youtube-control', (event, command) => {
  console.log('Control command from UI:', command);

  if (extensionSocket && extensionSocket.readyState === WebSocket.OPEN) {
    extensionSocket.send(JSON.stringify(command));
  } else {
    console.log('Extension not connected, cannot send command');
  }
});

// Forward youtube-control commands from WebSocket clients to the extension
function setupWebSocketForwarding(ws) {
  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      if (data.action === 'youtube-control' && extensionSocket && extensionSocket.readyState === WebSocket.OPEN) {
        extensionSocket.send(JSON.stringify(data));
      }
    } catch (e) {
      // Ignore parse errors
    }
  });
}

// Start WebSocket server for browser extension to connect
function startWebSocketServer() {
  wss = new WebSocket.Server({ port: 8765 });

  console.log('WebSocket server started on ws://localhost:8765');

  wss.on('connection', (ws) => {
    console.log('Browser extension connected!');
    extensionSocket = ws;
    setupWebSocketForwarding(ws);

    ws.on('message', (message) => {
      try {
        const data = JSON.parse(message);
        // Throttle console logging so the 60fps ambilight stream doesn't flood the terminal
        const now = Date.now();
        if (now - lastLogTime > 1000) {
          console.log('Received from extension:', data);
          lastLogTime = now;
        }

        // Forward to renderer (UI)
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('youtube-update', data);
        }

        // Video-frame ambilight colors → separate channel so UI can react
        if (data.ambient && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('ambient-update', data.ambient);
        }
        // Thumbnail accent color (album art) → drives the UI theme
        if (data.thumbColor && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('thumb-color', data.thumbColor);
        }
      } catch (e) {
        console.error('Failed to parse message:', e);
      }
    });

    ws.on('close', () => {
      console.log('Browser extension disconnected');
      extensionSocket = null;
    });
  });
}

app.whenReady().then(() => {
  startServer();
  createWindow();
  startWebSocketServer();
});

app.on('window-all-closed', () => {
  if (wss) wss.close();
  if (process.platform !== 'darwin') app.quit();
});
