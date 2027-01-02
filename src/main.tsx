import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';

declare global {
  interface Window {
    __cadenceApkBounce?: string;
  }
}

const rootEl = document.getElementById('root')!;
const apkDeepLink = typeof window !== 'undefined' ? window.__cadenceApkBounce : undefined;

if (apkDeepLink) {
  createRoot(rootEl).render(
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#08080A] px-6 text-center text-[#F8F8FA]">
      <div className="max-w-xs space-y-4">
        <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-white/15 border-t-[#22D3EE]" />
        <div className="text-sm font-semibold">Kembali ke aplikasi Cadence...</div>
        <a
          href={apkDeepLink}
          className="inline-flex items-center justify-center rounded-full bg-[#F8F8FA] px-5 py-2.5 text-xs font-bold text-[#08080A]"
        >
          Buka Cadence
        </a>
      </div>
    </div>
  );
} else {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
