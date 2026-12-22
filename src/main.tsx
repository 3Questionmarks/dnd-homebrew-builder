import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { startOnline } from './online/session'
import { installFloatingTips, installTitleTips } from './ui/floatTips'

installFloatingTips()
installTitleTips()
startOnline()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
