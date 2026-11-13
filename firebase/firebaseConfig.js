import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { firebaseOptions } from "./firebaseOptions.js";

// Initialize Firebase
const app = initializeApp(firebaseOptions);
const auth = getAuth(app);
const db = getFirestore(app);
export { app, auth, db };
