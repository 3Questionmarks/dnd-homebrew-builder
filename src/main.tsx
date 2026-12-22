import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { startParty } from './online/party'
import { startOnline } from './online/session'
import { installFloatingTips, installTitleTips } from './ui/floatTips'

installFloatingTips()
installTitleTips()
startOnline()
startParty()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
