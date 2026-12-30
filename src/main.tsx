import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { AdminPage } from './components/AdminPage'
import { LanguageProvider } from './i18n'

function isAdminPath() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  return path === '/truck_extra'
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageProvider>{isAdminPath() ? <AdminPage /> : <App />}</LanguageProvider>
  </StrictMode>,
)
