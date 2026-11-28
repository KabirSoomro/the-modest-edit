/**
 * THE MODEST EDIT — Firebase Cloud Integration Engine
 * Project ID: the-modest-edit
 * Services: Cloud Firestore, Realtime Database & Firebase Authentication
 */

const firebaseConfig = {
  apiKey: "AIzaSyAWB-ycaEvD-SNO4v-qhEL6gwV92VjupSI",
  authDomain: "the-modest-edit.firebaseapp.com",
  databaseURL: "https://the-modest-edit-default-rtdb.firebaseio.com",
  projectId: "the-modest-edit",
  storageBucket: "the-modest-edit.firebasestorage.app",
  messagingSenderId: "599569143211",
  appId: "1:599569143211:web:0cf15521c49f6e62152eee",
  measurementId: "G-71WCTR41F9"
};

// Authorized store administrator email
const TME_ADMIN_EMAIL = 'gkabeersoomro@gmail.com';

// Global Firebase handles
let fbApp = null;
let fbDb = null;
let fbRtdb = null;
let fbAuth = null;

try {
  if (typeof firebase !== 'undefined') {
    fbApp = firebase.apps.length ? firebase.app() : firebase.initializeApp(firebaseConfig);

    // Firestore
    if (typeof firebase.firestore === 'function') {
      try {
        fbDb = firebase.firestore();
      } catch (e) {
        console.warn('Firestore initialization notice:', e);
      }
    }

    // Realtime Database (Fallback / Sync)
    if (typeof firebase.database === 'function') {
      try {
        fbRtdb = firebase.database();
      } catch (e) {
        console.warn('Realtime Database notice:', e);
      }
    }

    // Firebase Authentication
    if (typeof firebase.auth === 'function') {
      try {
        fbAuth = firebase.auth();
      } catch (e) {
        console.warn('Firebase Auth notice:', e);
      }
    }
  }
} catch (err) {
  console.error('Firebase initialization error:', err);
}

/**
 * Computes SHA-256 hex digest using Web Crypto API (used for resilient Firestore user verification fallback)
 */
async function hashStringSHA256(str) {
  const normalized = String(str || '');
  if (window.crypto && window.crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(normalized);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Minimal deterministic fallback if crypto.subtle unavailable (e.g., insecure context)
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = ((hash << 5) - hash) + normalized.charCodeAt(i);
    hash |= 0;
  }
  return 'h_' + Math.abs(hash).toString(16);
}

/**
 * Normalizes an email into a safe Firestore/RTDB document ID
 */
function normalizeEmailKey(email) {
  return String(email || '').trim().toLowerCase().replace(/[.#$\[\]/]/g, '_');
}

/**
 * Saves a customer checkout order to Firebase
 */
async function saveOrderToFirebase(orderData) {
  const normalizedEmail = (orderData.email || '').trim().toLowerCase();
  const enhancedOrder = {
    ...orderData,
    userEmail: normalizedEmail,
    status: orderData.status || 'Pending',
    createdAt: new Date().toISOString(),
    timestamp: Date.now()
  };

  let savedId = orderData.orderId;

  if (fbDb) {
    try {
      await fbDb.collection('orders').doc(orderData.orderId).set(enhancedOrder);
      savedId = orderData.orderId;
    } catch (fsErr) {
      console.warn('Firestore order save failed, trying RTDB:', fsErr);
    }
  }

  if (fbRtdb) {
    try {
      await fbRtdb.ref('orders/' + orderData.orderId).set(enhancedOrder);
      savedId = orderData.orderId;
    } catch (rtErr) {
      console.warn('RTDB order save notice:', rtErr);
    }
  }

  try {
    const existingOrders = getLocalOrders();
    const filtered = existingOrders.filter(o => o.orderId !== orderData.orderId);
    filtered.unshift(enhancedOrder);
    localStorage.setItem('tme_saved_orders', JSON.stringify(filtered));
  } catch (lsErr) {}

  return savedId;
}

/**
 * Fetches orders belonging to a specific customer email or phone from Firebase + localStorage
 */
async function getUserOrdersFromFirebase(email, phone) {
  const targetEmail = (email || '').trim().toLowerCase();
  const targetPhone = (phone || '').replace(/[^0-9]/g, '');
  const resultsMap = new Map();

  const matchesCustomer = (order) => {
    const oEmail = (order.userEmail || order.email || '').trim().toLowerCase();
    const oPhone = (order.phone || '').replace(/[^0-9]/g, '');
    if (targetEmail && oEmail === targetEmail) return true;
    if (targetPhone && targetPhone.length >= 10 && oPhone.endsWith(targetPhone.slice(-10))) return true;
    return false;
  };

  if (fbDb && targetEmail) {
    try {
      const snap = await fbDb.collection('orders').where('userEmail', '==', targetEmail).get();
      snap.forEach(doc => {
        const d = { id: doc.id, ...doc.data() };
        resultsMap.set(d.orderId || d.id, d);
      });
    } catch (e) {
      console.warn('Firestore user orders query notice:', e);
    }
  }

  getLocalOrders().forEach(o => {
    if (matchesCustomer(o) && !resultsMap.has(o.orderId || o.id)) {
      resultsMap.set(o.orderId || o.id, o);
    }
  });

  return Array.from(resultsMap.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}

/**
 * Real-time listener for Orders (Used by Admin Dashboard)
 */
function listenToOrders(callback) {
  if (fbDb) {
    try {
      return fbDb.collection('orders').orderBy('timestamp', 'desc').onSnapshot((snapshot) => {
        const orders = [];
        snapshot.forEach(doc => {
          orders.push({ id: doc.id, ...doc.data() });
        });
        callback(orders);
      }, (err) => {
        console.warn('Firestore snapshot error, falling back:', err);
        fallbackListenCollection('orders', 'tme_saved_orders', callback);
      });
    } catch (e) {
      fallbackListenCollection('orders', 'tme_saved_orders', callback);
    }
  } else {
    fallbackListenCollection('orders', 'tme_saved_orders', callback);
  }
}

function fallbackListenCollection(rtdbPath, localStorageKey, callback) {
  if (fbRtdb) {
    try {
      fbRtdb.ref(rtdbPath).on('value', (snapshot) => {
        const val = snapshot.val();
        if (val) {
          const list = Object.keys(val).map(k => ({ id: k, ...val[k] }));
          list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
          callback(list);
        } else {
          callback(getLocalList(localStorageKey));
        }
      });
      return;
    } catch (e) {}
  }
  callback(getLocalList(localStorageKey));
}

function getLocalList(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]');
  } catch (e) {
    return [];
  }
}

function getLocalOrders() {
  return getLocalList('tme_saved_orders');
}

/**
 * Updates an order status
 */
async function updateOrderStatus(orderId, newStatus) {
  if (fbDb) {
    try {
      await fbDb.collection('orders').doc(orderId).update({ status: newStatus });
    } catch (e) {
      console.warn('Firestore update status error:', e);
    }
  }

  if (fbRtdb) {
    try {
      await fbRtdb.ref('orders/' + orderId).update({ status: newStatus });
    } catch (e) {}
  }

  try {
    const list = getLocalOrders();
    const target = list.find(o => o.orderId === orderId || o.id === orderId);
    if (target) {
      target.status = newStatus;
      localStorage.setItem('tme_saved_orders', JSON.stringify(list));
    }
  } catch (e) {}
}

/**
 * Deletes an order from Firebase + localStorage (Admin action)
 */
async function deleteOrderFromFirebase(orderId) {
  if (fbDb) {
    try {
      await fbDb.collection('orders').doc(orderId).delete();
    } catch (e) {
      console.warn('Firestore delete error:', e);
    }
  }

  if (fbRtdb) {
    try {
      await fbRtdb.ref('orders/' + orderId).remove();
    } catch (e) {}
  }

  try {
    const filtered = getLocalOrders().filter(o => o.orderId !== orderId && o.id !== orderId);
    localStorage.setItem('tme_saved_orders', JSON.stringify(filtered));
  } catch (e) {}
}

/**
 * Saves a contact message to Firebase + localStorage
 */
async function saveContactMessage(msgData) {
  const item = {
    ...msgData,
    id: 'MSG-' + Date.now(),
    status: 'Unread',
    date: new Date().toLocaleDateString('en-PK', { day: 'numeric', month: 'short', year: 'numeric' }),
    createdAt: new Date().toISOString(),
    timestamp: Date.now()
  };

  if (fbDb) {
    try {
      await fbDb.collection('messages').doc(item.id).set(item);
    } catch (e) {
      console.warn('Firestore message save notice:', e);
    }
  }
  if (fbRtdb) {
    try {
      await fbRtdb.ref('messages/' + item.id).set(item);
    } catch (e) {}
  }

  try {
    const list = getLocalList('tme_saved_messages');
    list.unshift(item);
    localStorage.setItem('tme_saved_messages', JSON.stringify(list));
  } catch (e) {}

  return item.id;
}

/**
 * Real-time listener for Contact Messages (Admin Dashboard)
 */
function listenToMessages(callback) {
  if (fbDb) {
    try {
      return fbDb.collection('messages').orderBy('timestamp', 'desc').onSnapshot((snapshot) => {
        const msgs = [];
        snapshot.forEach(doc => msgs.push({ id: doc.id, ...doc.data() }));
        callback(msgs);
      }, () => fallbackListenCollection('messages', 'tme_saved_messages', callback));
    } catch (e) {
      fallbackListenCollection('messages', 'tme_saved_messages', callback);
    }
  } else {
    fallbackListenCollection('messages', 'tme_saved_messages', callback);
  }
}

/**
 * Saves a newsletter subscriber email to Firebase
 */
async function saveNewsletterSubscriber(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return;
  const docId = normalizeEmailKey(cleanEmail);
  const subData = {
    email: cleanEmail,
    date: new Date().toLocaleDateString('en-PK', { day: 'numeric', month: 'short', year: 'numeric' }),
    createdAt: new Date().toISOString(),
    timestamp: Date.now()
  };

  if (fbDb) {
    try {
      await fbDb.collection('subscribers').doc(docId).set(subData, { merge: true });
    } catch (e) {
      console.warn('Newsletter Firestore save notice:', e);
    }
  }
  if (fbRtdb) {
    try {
      await fbRtdb.ref('subscribers/' + docId).set(subData);
    } catch (e) {}
  }

  try {
    const list = getLocalList('tme_saved_subscribers').filter(s => s.email !== cleanEmail);
    list.unshift(subData);
    localStorage.setItem('tme_saved_subscribers', JSON.stringify(list));
  } catch (e) {}
}

/**
 * Real-time listener for Newsletter Subscribers (Admin Dashboard)
 */
function listenToSubscribers(callback) {
  if (fbDb) {
    try {
      return fbDb.collection('subscribers').orderBy('timestamp', 'desc').onSnapshot((snapshot) => {
        const subs = [];
        snapshot.forEach(doc => subs.push({ id: doc.id, ...doc.data() }));
        callback(subs);
      }, () => fallbackListenCollection('subscribers', 'tme_saved_subscribers', callback));
    } catch (e) {
      fallbackListenCollection('subscribers', 'tme_saved_subscribers', callback);
    }
  } else {
    fallbackListenCollection('subscribers', 'tme_saved_subscribers', callback);
  }
}
