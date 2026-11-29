/**
 * THE MODEST EDIT — Authentication & Customer Account Manager
 * Provides Firebase Authentication + Firestore account persistence,
 * secure password verification, real-time order history, and checkout auto-fill.
 */

(function() {
  'use strict';

  const SESSION_KEY = 'tme_user_session';
  const USERS_LOCAL_KEY = 'tme_local_users';
  const ADMIN_EMAIL = 'gkabeersoomro@gmail.com';
  let currentUser = null;

  document.addEventListener('DOMContentLoaded', () => {
    initAuthSystem();
  });

  function initAuthSystem() {
    loadUserSession();
    injectAuthModal();
    updateNavAccountUI();
    bindAccountEvents();
    autoFillCheckoutIfLoggedIn();
    syncFirebaseAuthListener();
  }

  function syncFirebaseAuthListener() {
    if (typeof fbAuth !== 'undefined' && fbAuth) {
      fbAuth.onAuthStateChanged(async (fbUser) => {
        if (fbUser && !currentUser) {
          const email = (fbUser.email || '').toLowerCase();
          const profile = await fetchUserProfile(email);
          saveUserSession({
            uid: fbUser.uid,
            name: fbUser.displayName || (profile && profile.name) || email.split('@')[0],
            email: fbUser.email,
            phone: (profile && profile.phone) || '',
            role: email === ADMIN_EMAIL ? 'admin' : 'customer'
          });
        }
      });
    }
  }

  function loadUserSession() {
    try {
      const saved = localStorage.getItem(SESSION_KEY);
      currentUser = saved ? JSON.parse(saved) : null;
    } catch (e) {
      currentUser = null;
    }
  }

  function saveUserSession(user) {
    currentUser = user;
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    } catch (e) {}
    updateNavAccountUI();
    autoFillCheckoutIfLoggedIn();
    document.dispatchEvent(new CustomEvent('tme:auth-changed', { detail: user }));
  }

  function clearUserSession() {
    currentUser = null;
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch (e) {}
    updateNavAccountUI();
    document.dispatchEvent(new CustomEvent('tme:auth-changed', { detail: null }));
  }

  function updateNavAccountUI() {
    const accountBtns = document.querySelectorAll('#navAccountBtn, .mobile-account-btn');
    accountBtns.forEach(btn => {
      const labelEl = btn.querySelector('.account-btn-label');
      if (currentUser) {
        btn.classList.add('is-logged-in');
        const firstName = (currentUser.displayName || currentUser.name || 'Account').trim().split(' ')[0];
        if (labelEl) {
          labelEl.textContent = firstName;
        } else if (btn.classList.contains('mobile-account-btn')) {
          btn.textContent = `👤 My Account (${firstName})`;
        }
        btn.setAttribute('title', `Signed in as ${currentUser.name || currentUser.email}`);
      } else {
        btn.classList.remove('is-logged-in');
        if (labelEl) {
          labelEl.textContent = 'Sign In';
        } else if (btn.classList.contains('mobile-account-btn')) {
          btn.textContent = '👤 Sign In / My Account';
        }
        btn.setAttribute('title', 'Sign In or Create Account');
      }
    });
  }

  function autoFillCheckoutIfLoggedIn() {
    if (!currentUser) return;
    const nameInput = document.getElementById('fullName');
    const emailInput = document.getElementById('emailAddress');
    const phoneInput = document.getElementById('phoneNumber');

    if (nameInput && !nameInput.value) nameInput.value = currentUser.name || '';
    if (emailInput && !emailInput.value) emailInput.value = currentUser.email || '';
    if (phoneInput && !phoneInput.value && currentUser.phone) phoneInput.value = currentUser.phone || '';
  }

  function showAuthAlert(message, type = 'error') {
    const alertEl = document.getElementById('authModalAlert');
    if (!alertEl) return;
    if (!message) {
      alertEl.style.display = 'none';
      alertEl.textContent = '';
      return;
    }
    alertEl.textContent = message;
    alertEl.className = `auth-alert auth-alert-${type}`;
    alertEl.style.display = 'block';
  }

  /**
   * User storage helpers (Firestore + localStorage backup)
   */
  async function hashPassword(password) {
    if (typeof hashStringSHA256 === 'function') {
      return await hashStringSHA256(password);
    }
    return btoa(unescape(encodeURIComponent(password)));
  }

  function emailDocKey(email) {
    if (typeof normalizeEmailKey === 'function') {
      return normalizeEmailKey(email);
    }
    return String(email || '').trim().toLowerCase().replace(/[.#$\[\]/]/g, '_');
  }

  async function fetchUserProfile(email) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const key = emailDocKey(cleanEmail);

    if (typeof fbDb !== 'undefined' && fbDb) {
      try {
        const doc = await fbDb.collection('users').doc(key).get();
        if (doc.exists) return doc.data();
      } catch (e) {
        console.warn('Firestore user lookup notice:', e);
      }
    }

    try {
      const localUsers = JSON.parse(localStorage.getItem(USERS_LOCAL_KEY) || '{}');
      return localUsers[cleanEmail] || null;
    } catch (e) {
      return null;
    }
  }

  async function saveUserProfile(userRecord) {
    const cleanEmail = String(userRecord.email || '').trim().toLowerCase();
    const key = emailDocKey(cleanEmail);

    if (typeof fbDb !== 'undefined' && fbDb) {
      try {
        await fbDb.collection('users').doc(key).set(userRecord, { merge: true });
      } catch (e) {
        console.warn('Firestore user save notice:', e);
      }
    }

    try {
      const localUsers = JSON.parse(localStorage.getItem(USERS_LOCAL_KEY) || '{}');
      localUsers[cleanEmail] = userRecord;
      localStorage.setItem(USERS_LOCAL_KEY, JSON.stringify(localUsers));
    } catch (e) {}
  }

  function injectAuthModal() {
    if (document.getElementById('authModalBackdrop')) return;

    const modalHtml = `
      <div class="auth-modal-backdrop" id="authModalBackdrop" aria-hidden="true">
        <div class="auth-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="authDialogTitle">
          <button type="button" class="auth-close-btn" id="authCloseBtn" aria-label="Close dialog">&times;</button>

          <div class="auth-header">
            <span class="auth-brand-badge">The Modest Edit</span>
            <h3 class="auth-title" id="authDialogTitle">Welcome Back</h3>
            <p class="auth-subtitle" id="authDialogSubtitle">Sign in to track your orders, manage addresses &amp; enjoy express checkout.</p>
          </div>

          <div id="authModalAlert" class="auth-alert" style="display: none;" role="alert"></div>

          <!-- Logged Out View: Tabs & Forms -->
          <div id="authFormsContainer">
            <div class="auth-tabs">
              <button type="button" class="auth-tab-btn is-active" id="tabBtnSignIn">Sign In</button>
              <button type="button" class="auth-tab-btn" id="tabBtnSignUp">Create Account</button>
            </div>

            <!-- SIGN IN FORM -->
            <form id="formSignIn" class="auth-form-panel">
              <div class="auth-form-group">
                <label class="auth-label" for="signInEmail">Email Address</label>
                <input type="email" id="signInEmail" class="auth-input" placeholder="e.g. gkabeersoomro@gmail.com" autocomplete="email" required>
              </div>

              <div class="auth-form-group">
                <label class="auth-label" for="signInPassword">Password</label>
                <input type="password" id="signInPassword" class="auth-input" placeholder="Enter your password" autocomplete="current-password" required>
              </div>

              <button type="submit" class="auth-submit-btn" id="btnSubmitSignIn">Sign In</button>

              <div class="auth-divider"><span>Or Continue With</span></div>

              <button type="button" class="auth-google-btn" id="btnGoogleSignIn">
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                </svg>
                <span>Continue with Google</span>
              </button>
            </form>

            <!-- SIGN UP FORM -->
            <form id="formSignUp" class="auth-form-panel" style="display: none;">
              <div class="auth-form-group">
                <label class="auth-label" for="signUpName">Full Name</label>
                <input type="text" id="signUpName" class="auth-input" placeholder="e.g. Ghulam Kabir" autocomplete="name" required>
              </div>

              <div class="auth-form-group">
                <label class="auth-label" for="signUpEmail">Email Address</label>
                <input type="email" id="signUpEmail" class="auth-input" placeholder="e.g. gkabeersoomro@gmail.com" autocomplete="email" required>
              </div>

              <div class="auth-form-group">
                <label class="auth-label" for="signUpPhone">Mobile Number (Pakistan)</label>
                <input type="tel" id="signUpPhone" class="auth-input" placeholder="03168465697" autocomplete="tel" required>
              </div>

              <div class="auth-form-group">
                <label class="auth-label" for="signUpPassword">Password</label>
                <input type="password" id="signUpPassword" class="auth-input" placeholder="Minimum 6 characters" minlength="6" autocomplete="new-password" required>
              </div>

              <button type="submit" class="auth-submit-btn" id="btnSubmitSignUp">Create Account</button>
            </form>
          </div>

          <!-- Logged In View: Profile & Orders Dashboard -->
          <div id="authProfileContainer" style="display: none;">
            <div class="auth-profile-box">
              <div class="auth-avatar-circle" id="authProfileInitial">A</div>
              <div class="auth-profile-info">
                <h4 id="authProfileName">Customer</h4>
                <p id="authProfileEmail"></p>
                <p id="authProfileRole" class="auth-role-tag">Valued Member</p>
              </div>
            </div>

            <ul class="auth-menu-list">
              <li class="auth-menu-item" id="authAdminMenuItem" style="display: none;">
                <a href="admin.html" class="auth-menu-link">
                  <span>⚙️ Store Operations &amp; Orders Portal</span>
                  <span>&rarr;</span>
                </a>
              </li>
              <li class="auth-menu-item">
                <a href="shop.html" class="auth-menu-link">
                  <span>🛍️ Browse Latest Collection</span>
                  <span>&rarr;</span>
                </a>
              </li>
              <li class="auth-menu-item">
                <a href="cart.html" class="auth-menu-link">
                  <span>🛒 View Shopping Bag</span>
                  <span>&rarr;</span>
                </a>
              </li>
            </ul>

            <h5 class="auth-orders-heading">My Order History</h5>
            <div class="auth-orders-preview" id="authOrdersPreviewList">
              <div style="text-align: center; padding: 1rem; color: var(--text-muted); font-size: 0.85rem;">Loading orders...</div>
            </div>

            <button type="button" class="auth-signout-btn" id="btnSignOut">
              Sign Out
            </button>
          </div>

        </div>
      </div>
    `;

    document.body.insertAdjacentHTML('beforeend', modalHtml);
  }

  function bindAccountEvents() {
    const backdrop = document.getElementById('authModalBackdrop');
    const closeBtn = document.getElementById('authCloseBtn');
    const tabSignIn = document.getElementById('tabBtnSignIn');
    const tabSignUp = document.getElementById('tabBtnSignUp');
    const formSignIn = document.getElementById('formSignIn');
    const formSignUp = document.getElementById('formSignUp');
    const btnGoogle = document.getElementById('btnGoogleSignIn');
    const btnSignOut = document.getElementById('btnSignOut');

    document.addEventListener('click', (e) => {
      const targetBtn = e.target.closest('#navAccountBtn, .mobile-account-btn');
      if (targetBtn) {
        e.preventDefault();
        openAuthModal();
      }
    });

    if (closeBtn) closeBtn.addEventListener('click', closeAuthModal);
    if (backdrop) {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeAuthModal();
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && backdrop && backdrop.classList.contains('is-open')) {
        closeAuthModal();
      }
    });

    if (tabSignIn && tabSignUp) {
      tabSignIn.addEventListener('click', () => {
        showAuthAlert('');
        tabSignIn.classList.add('is-active');
        tabSignUp.classList.remove('is-active');
        formSignIn.style.display = 'block';
        formSignUp.style.display = 'none';
        document.getElementById('authDialogTitle').textContent = 'Welcome Back';
        document.getElementById('authDialogSubtitle').textContent = 'Sign in to track your orders, manage addresses & enjoy express checkout.';
      });

      tabSignUp.addEventListener('click', () => {
        showAuthAlert('');
        tabSignUp.classList.add('is-active');
        tabSignIn.classList.remove('is-active');
        formSignIn.style.display = 'none';
        formSignUp.style.display = 'block';
        document.getElementById('authDialogTitle').textContent = 'Join The Modest Edit';
        document.getElementById('authDialogSubtitle').textContent = 'Create your account for 1-click checkout and order tracking across Pakistan.';
      });
    }

    // Google Sign-In
    if (btnGoogle) {
      btnGoogle.addEventListener('click', async () => {
        showAuthAlert('');
        if (typeof fbAuth === 'undefined' || !fbAuth || typeof firebase === 'undefined' || !firebase.auth) {
          showAuthAlert('Google Sign-In is unavailable offline. Please use Email & Password.');
          return;
        }
        try {
          const provider = new firebase.auth.GoogleAuthProvider();
          const result = await fbAuth.signInWithPopup(provider);
          const fbUser = result.user;
          const cleanEmail = (fbUser.email || '').toLowerCase();
          const existing = await fetchUserProfile(cleanEmail);
          const userObj = {
            uid: fbUser.uid,
            name: fbUser.displayName || (existing && existing.name) || cleanEmail.split('@')[0],
            email: fbUser.email,
            phone: (existing && existing.phone) || fbUser.phoneNumber || '',
            role: cleanEmail === ADMIN_EMAIL ? 'admin' : 'customer',
            updatedAt: new Date().toISOString()
          };
          await saveUserProfile(userObj);
          saveUserSession(userObj);
          if (typeof showToast === 'function') showToast(`Assalam-o-Alaikum, ${userObj.name}!`, 'success');
          renderAuthViews();
        } catch (err) {
          console.warn('Google Sign-In error:', err);
          if (err && (err.code === 'auth/operation-not-allowed' || err.code === 'auth/configuration-not-found')) {
            showAuthAlert('Google Sign-In is not enabled yet in Firebase Authentication. Please sign in or register with Email & Password above.');
          } else if (err && err.code !== 'auth/popup-closed-by-user') {
            showAuthAlert(err.message || 'Could not complete Google Sign-In.');
          }
        }
      });
    }

    // Sign In submit
    if (formSignIn) {
      formSignIn.addEventListener('submit', async (e) => {
        e.preventDefault();
        showAuthAlert('');

        const email = document.getElementById('signInEmail').value.trim().toLowerCase();
        const password = document.getElementById('signInPassword').value;
        const submitBtn = document.getElementById('btnSubmitSignIn');

        if (!email || !password) {
          showAuthAlert('Please enter both your email address and password.');
          return;
        }

        const origText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Signing in...';

        try {
          let firebaseAuthHandled = false;

          if (typeof fbAuth !== 'undefined' && fbAuth) {
            try {
              const userCred = await fbAuth.signInWithEmailAndPassword(email, password);
              const existingProfile = await fetchUserProfile(email);
              const user = {
                uid: userCred.user.uid,
                name: userCred.user.displayName || (existingProfile && existingProfile.name) || email.split('@')[0],
                email: userCred.user.email,
                phone: (existingProfile && existingProfile.phone) || '',
                role: email === ADMIN_EMAIL ? 'admin' : 'customer'
              };
              saveUserSession(user);
              if (typeof showToast === 'function') showToast(`Welcome back, ${user.name}!`, 'success');
              renderAuthViews();
              return;
            } catch (fbErr) {
              const code = fbErr && fbErr.code;
              if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
                // Only fail immediately if NOT falling back to a pre-existing Firestore-only record
                const localOrFirestoreUser = await fetchUserProfile(email);
                const passHash = await hashPassword(password);
                if (!localOrFirestoreUser || localOrFirestoreUser.passwordHash !== passHash) {
                  showAuthAlert('Incorrect email or password. Please try again.');
                  return;
                }
                firebaseAuthHandled = true;
              } else if (code === 'auth/too-many-requests') {
                showAuthAlert('Too many failed attempts. Please wait a moment and try again.');
                return;
              }
            }
          }

          // Verify against Firestore / local registered profile
          const profile = await fetchUserProfile(email);
          const enteredHash = await hashPassword(password);

          if (!profile) {
            showAuthAlert('No account found with this email. Please click "Create Account" to register.');
            return;
          }

          if (!firebaseAuthHandled && profile.passwordHash && profile.passwordHash !== enteredHash) {
            showAuthAlert('Incorrect password. Please check your password and try again.');
            return;
          }

          const loggedUser = {
            name: profile.name || email.split('@')[0],
            email: profile.email || email,
            phone: profile.phone || '',
            role: email === ADMIN_EMAIL ? 'admin' : 'customer'
          };
          saveUserSession(loggedUser);
          if (typeof showToast === 'function') showToast(`Welcome back, ${loggedUser.name}!`, 'success');
          renderAuthViews();
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = origText;
        }
      });
    }

    // Sign Up submit
    if (formSignUp) {
      formSignUp.addEventListener('submit', async (e) => {
        e.preventDefault();
        showAuthAlert('');

        const name = document.getElementById('signUpName').value.trim();
        const email = document.getElementById('signUpEmail').value.trim().toLowerCase();
        const phone = document.getElementById('signUpPhone').value.trim();
        const password = document.getElementById('signUpPassword').value;
        const submitBtn = document.getElementById('btnSubmitSignUp');

        if (!name || !email || !phone || password.length < 6) {
          showAuthAlert('Please complete all fields (password must be at least 6 characters).');
          return;
        }

        const origText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Creating account...';

        try {
          const existingProfile = await fetchUserProfile(email);
          if (existingProfile) {
            showAuthAlert('An account with this email already exists. Please sign in instead.');
            return;
          }

          const passHash = await hashPassword(password);
          let uid = 'user_' + Date.now();

          if (typeof fbAuth !== 'undefined' && fbAuth) {
            try {
              const userCred = await fbAuth.createUserWithEmailAndPassword(email, password);
              uid = userCred.user.uid;
              await userCred.user.updateProfile({ displayName: name });
            } catch (fbErr) {
              const code = fbErr && fbErr.code;
              if (code === 'auth/email-already-in-use') {
                showAuthAlert('This email is already registered. Please sign in instead.');
                return;
              }
              console.warn('Firebase signup notice:', fbErr);
            }
          }

          const userRecord = {
            uid,
            name,
            email,
            phone,
            passwordHash: passHash,
            role: email === ADMIN_EMAIL ? 'admin' : 'customer',
            createdAt: new Date().toISOString()
          };

          await saveUserProfile(userRecord);
          saveUserSession({
            uid,
            name,
            email,
            phone,
            role: userRecord.role
          });

          if (typeof showToast === 'function') {
            showToast(`Account created! Welcome to The Modest Edit, ${name}.`, 'success');
          }
          renderAuthViews();
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = origText;
        }
      });
    }

    // Sign Out
    if (btnSignOut) {
      btnSignOut.addEventListener('click', () => {
        if (typeof fbAuth !== 'undefined' && fbAuth) {
          try { fbAuth.signOut(); } catch (e) {}
        }
        clearUserSession();
        if (typeof showToast === 'function') {
          showToast('You have been safely signed out.', 'info');
        }
        closeAuthModal();
      });
    }
  }

  function openAuthModal() {
    const backdrop = document.getElementById('authModalBackdrop');
    if (!backdrop) return;
    showAuthAlert('');
    renderAuthViews();
    backdrop.classList.add('is-open');
    backdrop.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeAuthModal() {
    const backdrop = document.getElementById('authModalBackdrop');
    if (!backdrop) return;
    backdrop.classList.remove('is-open');
    backdrop.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  function renderAuthViews() {
    const formsContainer = document.getElementById('authFormsContainer');
    const profileContainer = document.getElementById('authProfileContainer');
    const titleEl = document.getElementById('authDialogTitle');
    const subtitleEl = document.getElementById('authDialogSubtitle');

    if (currentUser) {
      if (formsContainer) formsContainer.style.display = 'none';
      if (profileContainer) profileContainer.style.display = 'block';

      const firstName = (currentUser.name || 'Friend').trim().split(' ')[0];
      titleEl.textContent = `Assalam-o-Alaikum, ${firstName}`;
      subtitleEl.textContent = 'Manage your personal profile and track your orders across Pakistan.';

      document.getElementById('authProfileName').textContent = currentUser.name || 'Member';
      document.getElementById('authProfileEmail').textContent = currentUser.email || '';
      document.getElementById('authProfileInitial').textContent = (currentUser.name || 'M').charAt(0).toUpperCase();

      const roleEl = document.getElementById('authProfileRole');
      const adminMenuItem = document.getElementById('authAdminMenuItem');
      const isAdmin = currentUser.email && currentUser.email.toLowerCase() === ADMIN_EMAIL;

      if (isAdmin) {
        roleEl.textContent = 'Store Administrator';
        if (adminMenuItem) adminMenuItem.style.display = 'block';
      } else {
        roleEl.textContent = 'Verified Member';
        if (adminMenuItem) adminMenuItem.style.display = 'none';
      }

      renderUserOrdersPreview();
    } else {
      if (formsContainer) formsContainer.style.display = 'block';
      if (profileContainer) profileContainer.style.display = 'none';
      titleEl.textContent = 'Welcome Back';
      subtitleEl.textContent = 'Sign in to track your orders, manage addresses & enjoy express checkout.';
    }
  }

  async function renderUserOrdersPreview() {
    const previewList = document.getElementById('authOrdersPreviewList');
    if (!previewList || !currentUser) return;

    previewList.innerHTML = '<div style="text-align: center; padding: 1rem; color: var(--text-muted); font-size: 0.85rem;">Loading your orders...</div>';

    let orders = [];
    if (typeof getUserOrdersFromFirebase === 'function') {
      orders = await getUserOrdersFromFirebase(currentUser.email, currentUser.phone);
    } else {
      try {
        const all = JSON.parse(localStorage.getItem('tme_saved_orders') || '[]');
        orders = all.filter(o => (o.email || '').toLowerCase() === (currentUser.email || '').toLowerCase());
      } catch (e) {}
    }

    if (!orders || orders.length === 0) {
      previewList.innerHTML = `
        <div style="text-align: center; padding: 1.25rem 0.5rem; color: var(--text-muted); font-size: 0.85rem;">
          No orders placed with this account yet. <a href="shop.html" style="color: var(--primary); font-weight: 600;">Explore Catalog</a>
        </div>
      `;
      return;
    }

    previewList.innerHTML = orders.slice(0, 5).map(o => {
      const status = o.status || 'Pending';
      let statusColor = '#E08700';
      if (status === 'Delivered') statusColor = '#2B8A3E';
      else if (status === 'Dispatched') statusColor = '#7A3E9D';
      else if (status === 'Confirmed') statusColor = '#1D6FB8';
      else if (status === 'Cancelled') statusColor = '#C92A2A';

      return `
        <div class="auth-order-mini">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
            <strong>#${o.orderId || o.id}</strong>
            <span style="font-size: 0.72rem; font-weight: 700; color: ${statusColor}; text-transform: uppercase;">
              ${status}
            </span>
          </div>
          <div style="color: var(--text-muted); font-size: 0.78rem;">
            ${o.date || 'Recent'} &bull; Rs. ${(o.total || 0).toLocaleString()} (${(o.items || []).length} items)
          </div>
        </div>
      `;
    }).join('');
  }

  window.TME_AUTH = {
    getUser: () => currentUser,
    saveSession: saveUserSession,
    fetchProfile: fetchUserProfile,
    saveProfile: saveUserProfile,
    hashPassword: hashPassword,
    openModal: openAuthModal,
    closeModal: closeAuthModal,
    signOut: clearUserSession,
    ADMIN_EMAIL: ADMIN_EMAIL
  };
})();
