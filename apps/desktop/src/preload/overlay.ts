import { contextBridge } from 'electron'
import {
  LIST_COMMAND_CHANNELS,
  LIST_EVENT_CHANNELS,
  OVERLAY_COMMAND_CHANNELS,
  OVERLAY_EVENT_CHANNELS,
  type ChromeCommands,
  type ChromeEvents,
  type OverlayCommands,
  type OverlayEvents
} from '@scbrowser/shared'
import { createBridge } from './bridge'
import { followTheme } from './theme'

contextBridge.exposeInMainWorld(
  'scbOverlay',
  createBridge<OverlayCommands, OverlayEvents>(OVERLAY_COMMAND_CHANNELS, OVERLAY_EVENT_CHANNELS)
)
// The lists under the new topbar are the new sidebar's own, so they ask on its channels: only those they use.
contextBridge.exposeInMainWorld('scb', createBridge<ChromeCommands, ChromeEvents>(LIST_COMMAND_CHANNELS, LIST_EVENT_CHANNELS))
followTheme()
