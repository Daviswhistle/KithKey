import { defineConfig } from 'vite';
import react from '@tailwindcss/vite';
import reactPlugin from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [reactPlugin(), react()],
});
