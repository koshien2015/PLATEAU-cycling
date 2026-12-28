import { createRoot } from 'react-dom/client'
import '@fontsource/chakra-petch/latin-700.css'
import { App } from './ui/App'
import './ui/app.css'

createRoot(document.getElementById('root')!).render(<App />)
