import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { startParty } from './online/party'
import { startReports } from './online/reports'
import { startOnline } from './online/session'
import { startPartySounds } from './sound/party'
import { installFloatingTips, installTitleTips } from './ui/floatTips'

installFloatingTips()
installTitleTips()
startOnline()
startParty()
startPartySounds()
startReports()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
