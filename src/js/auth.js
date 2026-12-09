import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  isFirebaseConfigured,
  firebaseConfigError,
  allowedEmail,
  auth,
  googleProvider,
} from './firebase.js';

function isUserAllowed(user) {
  if (!user) return false;
  if (!allowedEmail) return true;
  return (user.email || '').trim().toLowerCase() === allowedEmail;
}

function hydrateUserUI(user) {
  if (typeof document === 'undefined' || !user) return;

  const displayName = user.displayName || user.email || 'ผู้ใช้งาน';
  const email = user.email || '';

  document.querySelectorAll('[data-user-name]').forEach((el) => {
    el.textContent = displayName;
  });

  document.querySelectorAll('[data-user-email]').forEach((el) => {
    el.textContent = email;
  });

  document.querySelectorAll('[data-user-avatar]').forEach((el) => {
    if (el.tagName === 'IMG') {
      if (user.photoURL) {
        el.src = user.photoURL;
      }
      el.alt = displayName;
    } else if (user.photoURL) {
      el.style.backgroundImage = `url("${user.photoURL}")`;
      el.style.backgroundSize = 'cover';
      el.style.backgroundPosition = 'center';
    }
  });

  document.querySelectorAll('[data-signout]').forEach((el) => {
    if (el.dataset.signoutBound === 'true') return;
    el.dataset.signoutBound = 'true';
    el.addEventListener('click', async (e) => {
      e.preventDefault();
      await signOutUser();
    });
  });
}

export async function signInWithGoogle() {
  if (!isFirebaseConfigured || !auth || !googleProvider) {
    throw new Error(firebaseConfigError || 'ยังไม่ได้ตั้งค่า Firebase');
  }

  const result = await signInWithPopup(auth, googleProvider);
  const user = result.user;

  if (!isUserAllowed(user)) {
    await signOut(auth);
    const err = new Error(
      `บัญชี ${user?.email || ''} ไม่ได้รับอนุญาตให้เข้าใช้งานระบบนี้`,
    );
    err.code = 'auth/unauthorized-email';
    throw err;
  }

  return user;
}

export async function signOutUser() {
  if (auth) {
    try {
      await signOut(auth);
    } catch {
      // ignore sign-out errors and redirect
    }
  }
  if (typeof window !== 'undefined') {
    window.location.replace('signin.html');
  }
}

export function requireAuth(onAuthenticated) {
  if (!isFirebaseConfigured || !auth) {
    if (typeof window !== 'undefined') {
      window.location.replace('signin.html');
    }
    return () => {};
  }

  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      if (typeof window !== 'undefined') {
        window.location.replace('signin.html');
      }
      return;
    }

    if (!isUserAllowed(user)) {
      await signOut(auth);
      if (typeof window !== 'undefined') {
        window.location.replace('signin.html?error=unauthorized');
      }
      return;
    }

    hydrateUserUI(user);
    if (typeof onAuthenticated === 'function') {
      await onAuthenticated(user);
    }
  });
}

export function redirectIfAuthenticated(target = 'index.html') {
  if (!isFirebaseConfigured || !auth) {
    return () => {};
  }

  return onAuthStateChanged(auth, (user) => {
    if (user && isUserAllowed(user)) {
      if (typeof window !== 'undefined') {
        window.location.replace(target);
      }
    }
  });
}
