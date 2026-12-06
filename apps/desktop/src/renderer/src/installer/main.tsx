import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { InstallerApp } from './InstallerApp'
import './installer.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <InstallerApp />
  </StrictMode>
)
