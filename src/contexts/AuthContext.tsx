import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, googleProvider } from '../lib/firebase';
import { BOOTSTRAPPED_ADMIN_EMAIL, type StaffMember } from '../types/school';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isAuthorized: boolean;
  isAdmin: boolean;
  staffProfile: StaffMember | null;
  authError: string | null;
  signIn: () => Promise<void>;
  logOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [staffProfile, setStaffProfile] = useState<StaffMember | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    void getRedirectResult(auth).catch((err) => {
      const msg = err instanceof Error ? err.message : 'تعذر إكمال تسجيل الدخول.';
      setAuthError(msg);
    });

    let settled = false;
    const authTimeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        setAuthReady(true);
      }
    }, 6000);

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthError(null);

      if (!firebaseUser) {
        settled = true;
        window.clearTimeout(authTimeout);
        setIsAuthorized(false);
        setIsAdmin(false);
        setStaffProfile(null);
        setAuthReady(true);
        return;
      }

      try {
        const isBootstrappedAdmin =
          firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
          firebaseUser.emailVerified;

        let adminDocExists = false;
        let activeStaff: StaffMember | null = null;

        try {
          const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
          adminDocExists = adminSnap.exists();
        } catch {
          adminDocExists = false;
        }

        try {
          const staffSnap = await getDoc(doc(db, 'staff', firebaseUser.uid));
          if (staffSnap.exists()) {
            const data = staffSnap.data() as StaffMember;
            if (data.active) {
              activeStaff = data;
            }
          }
        } catch {
          activeStaff = null;
        }

        const adminFlag = isBootstrappedAdmin || adminDocExists;
        setIsAdmin(adminFlag);
        setStaffProfile(activeStaff);
        setIsAuthorized(adminFlag || Boolean(activeStaff));
      } catch (err) {
        console.error('Role verification failed:', err);
        setIsAuthorized(false);
        setIsAdmin(false);
      } finally {
        settled = true;
        window.clearTimeout(authTimeout);
        setAuthReady(true);
      }
    });

    return () => {
      window.clearTimeout(authTimeout);
      unsubscribe();
    };
  }, []);

  const signIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          const msg =
            redirectErr instanceof Error ? redirectErr.message : 'تعذر تسجيل الدخول.';
          setAuthError(msg);
          return;
        }
      }
      const msg = err instanceof Error ? err.message : 'تعذر تسجيل الدخول.';
      setAuthError(msg);
    }
  };

  const logOut = async () => {
    setAuthError(null);
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        isAuthorized,
        isAdmin,
        staffProfile,
        authError,
        signIn,
        logOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
