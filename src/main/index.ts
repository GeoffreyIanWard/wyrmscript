import { app, shell, BrowserWindow, ipcMain, screen } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { COMPANION_FRAME, TITLE_BAR_OVERLAY_HEIGHT } from '../shared/types'
import type { WindowGeometry } from '../shared/types'
import { registerIpc } from './wyrm/ipc'
import { maximiseAsFullScreen } from './wyrm/maximise'
import { createQuitGate } from './wyrm/quitGate'
import { COMPANION_MIN, placeCompanion } from './wyrm/companion'
import { readSettings, writeSettings } from './wyrm/settings'

/** The app's own window: the one the page runs in and quitting is asked of.
 *  Never "the first window", which can be the second one (F-54). */
let main: BrowserWindow | null = null

/** Where the second window was last left. Read once, before it can be opened,
 *  because main has to answer for its size without waiting. */
let companionBounds: WindowGeometry | undefined

/** Remembers where the second window is put, once it has stopped moving. */
function rememberPlace(win: BrowserWindow): void {
  let timer: NodeJS.Timeout | undefined
  const note = (): void => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return
      companionBounds = win.getNormalBounds()
      void writeSettings({ companionBounds }).catch(() => {})
    }, 400)
  }
  win.on('move', note)
  win.on('resize', note)
  win.on('closed', () => clearTimeout(timer))
}

function createWindow(): void {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 800,
    minHeight: 560,
    show: false,
    title: 'WyrmStar',
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 10, y: 10 } }
      : {}),
    // F-39: Windows previously got no equivalent of the macOS branch above,
    // so the native title bar sat stacked on top of the app's own retro menu
    // bar — two chrome bars, only on Windows. `hidden` + an overlay removes
    // the frame while keeping real minimize/maximize/close buttons, and
    // `.menu-bar` is already an app-region drag handle on every platform, so
    // the window stays movable. Colours are placeholders for the first paint
    // only; the renderer recolours them to the live palette via
    // `setTitleBarOverlay` (see `App.tsx`).
    ...(process.platform === 'win32'
      ? {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: {
            color: '#ffffff',
            symbolColor: '#000000',
            height: TITLE_BAR_OVERLAY_HEIGHT
          }
        }
      : {}),
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      spellcheck: false
    }
  })

  // On Windows and Linux the close box is how the app is quit (closing the
  // last window quits it), so it goes the way every quit goes: the window
  // saves first. Let through once the quit is under way.
  mainWindow.on('close', (e) => {
    if (process.platform === 'darwin' || quitGate.isQuitting()) return
    e.preventDefault()
    app.quit()
  })

  maximiseAsFullScreen(mainWindow, process.platform)
  // Told to the page so it can offer a way back: on Windows, full screen
  // takes the window's own minimise, restore and close buttons away.
  mainWindow.on('enter-full-screen', () => mainWindow.webContents.send('window:fullscreen', true))
  mainWindow.on('leave-full-screen', () => mainWindow.webContents.send('window:fullscreen', false))

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  main = mainWindow
  mainWindow.webContents.setWindowOpenHandler((details) => {
    // F-54: the second window, for another monitor. The page opens it empty
    // and draws into it; nothing else is ever opened in the app.
    if (details.frameName === COMPANION_FRAME && details.url === 'about:blank') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          ...placeCompanion(
            mainWindow.getBounds(),
            screen.getAllDisplays().map((d) => d.workArea),
            companionBounds
          ),
          minWidth: COMPANION_MIN.width,
          minHeight: COMPANION_MIN.height,
          title: 'WyrmStar',
          backgroundColor: '#ffffff',
          autoHideMenuBar: true,
          // An ordinary frame of its own: it is moved between monitors, and
          // maximised there, by what the system already gives every window.
          titleBarStyle: 'default',
          ...(process.platform === 'linux' ? { icon } : {})
        }
      }
    }
    shell.openExternal(details.url)
    return { action: 'deny' }
  })
  let companion: BrowserWindow | null = null
  mainWindow.webContents.on('did-create-window', (win) => {
    companion = win
    rememberPlace(win)
    win.on('closed', () => (companion = null))
    win.webContents.setWindowOpenHandler((details) => {
      shell.openExternal(details.url)
      return { action: 'deny' }
    })
  })
  // It is drawn by this window's page, so it goes when this one does.
  mainWindow.on('closed', () => {
    main = null
    companion?.destroy()
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(async () => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.wyrmstar.app')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  registerIpc()
  companionBounds = (await readSettings()).companionBounds

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (!main) createWindow()
  })
})

// Every way to quit — File → Quit, ⌘Q, the app menu, the Dock, and the close
// box off the Mac — goes through the window first, so the page is saved and every open project
// checkpointed before the app goes (`wyrm/quitGate.ts`).
const quitGate = createQuitGate({
  ask: () => {
    if (!main || main.isDestroyed()) return false
    main.webContents.send('app:quit-requested')
    return true
  },
  quit: () => app.quit(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout)
})
app.on('before-quit', (e) => quitGate.beforeQuit(() => e.preventDefault()))
ipcMain.on('app:quit-ack', () => quitGate.acknowledged())
ipcMain.handle('app:quit', () => quitGate.quitNow())

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
