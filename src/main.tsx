import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { AdminPage } from './components/AdminPage'

function isAdminPath() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  return path === '/truck_extra'
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isAdminPath() ? <AdminPage /> : <App />}
  </StrictMode>,
)
