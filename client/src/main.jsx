import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { ApiReadIndicator } from './ui/LoadingIndicator.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ApiReadIndicator />
    <App />
  </StrictMode>,
)
