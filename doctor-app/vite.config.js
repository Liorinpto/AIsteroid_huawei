import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
export default defineConfig({ plugins:[tailwindcss(),react()], base:'/', build:{target:'es2022'}, server:{proxy:{'/api':'http://localhost:3001'}} })
