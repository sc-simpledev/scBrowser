import { contextBridge } from 'electron'
import { INSTALLER_COMMAND_CHANNELS, INSTALLER_EVENT_CHANNELS, type InstallerCommands, type InstallerEvents } from '@scbrowser/shared'
import { createBridge } from './bridge'

// The Linux install window (main/installer.ts) reaches only its own three commands and one event.
contextBridge.exposeInMainWorld('scbInstaller', createBridge<InstallerCommands, InstallerEvents>(INSTALLER_COMMAND_CHANNELS, INSTALLER_EVENT_CHANNELS))
