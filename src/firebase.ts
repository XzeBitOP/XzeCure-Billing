import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

// Public client config for the same Firebase project as www.xzecure.com.
export const firebaseConfig = {
  projectId: "gen-lang-client-0983057903",
  appId: "1:936247255031:web:b2213a6fbd0237360098f2",
  apiKey: "AIzaSyD6vkmFz0rrzn-xpGQwfXq3Szx-x6Onp8I",
  authDomain: "gen-lang-client-0983057903.firebaseapp.com",
  storageBucket: "gen-lang-client-0983057903.firebasestorage.app",
  messagingSenderId: "936247255031",
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
