import { isFirebaseConfigured, firebaseConfigError } from './firebase.js';
import { signInWithGoogle, redirectIfAuthenticated } from './auth.js';

const googleSignInBtn = document.getElementById('googleSignInBtn');
const googleSignInIcon = document.getElementById('googleSignInIcon');
const googleSignInSpinner = document.getElementById('googleSignInSpinner');
const googleSignInLabel = document.getElementById('googleSignInLabel');
const authErrorEl = document.getElementById('authError');
const configWarningEl = document.getElementById('configWarning');

function showError(message) {
  if (!authErrorEl) return;
  authErrorEl.textContent = message;
  authErrorEl.classList.remove('hidden');
}

function clearError() {
  if (!authErrorEl) return;
  authErrorEl.textContent = '';
  authErrorEl.classList.add('hidden');
}

function setLoading(loading) {
  if (!googleSignInBtn) return;
  googleSignInBtn.disabled = loading;
  googleSignInIcon?.classList.toggle('hidden', loading);
  googleSignInSpinner?.classList.toggle('hidden', !loading);
  if (googleSignInLabel) {
    googleSignInLabel.textContent = loading ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบด้วย Google';
  }
}

function mapAuthError(error) {
  const code = error?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'ยกเลิกการเข้าสู่ระบบก่อนเสร็จสมบูรณ์ กรุณาลองใหม่อีกครั้ง';
    case 'auth/popup-blocked':
      return 'เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาตป๊อปอัปสำหรับเว็บไซต์นี้แล้วลองใหม่';
    case 'auth/cancelled-popup-request':
      return 'มีคำขอเข้าสู่ระบบซ้ำซ้อน กรุณาลองใหม่อีกครั้ง';
    case 'auth/unauthorized-domain':
      return 'โดเมนนี้ยังไม่ได้รับอนุญาตใน Firebase Authentication (Authorized domains)';
    case 'auth/network-request-failed':
      return 'ไม่สามารถเชื่อมต่อเครือข่ายได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่';
    case 'auth/unauthorized-email':
      return 'บัญชี Google นี้ไม่ได้รับอนุญาตให้เข้าใช้งานพอร์ตนี้';
    default:
      return error?.message || 'เกิดข้อผิดพลาดในการเข้าสู่ระบบ กรุณาลองใหม่อีกครั้ง';
  }
}

function init() {
  if (!isFirebaseConfigured) {
    if (configWarningEl) {
      configWarningEl.textContent =
        firebaseConfigError ||
        'ยังไม่ได้ตั้งค่า Firebase ในไฟล์ .env กรุณาคัดลอก .env.example เป็น .env และกรอกค่า Firebase Config ก่อนใช้งาน';
      configWarningEl.classList.remove('hidden');
    }
    if (googleSignInBtn) {
      googleSignInBtn.disabled = true;
    }
    return;
  }

  redirectIfAuthenticated('index.html');

  googleSignInBtn?.addEventListener('click', async () => {
    clearError();
    setLoading(true);
    try {
      await signInWithGoogle();
      window.location.replace('index.html');
    } catch (error) {
      showError(mapAuthError(error));
      setLoading(false);
    }
  });
}

init();
