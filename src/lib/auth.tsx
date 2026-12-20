import { useEffect, useState } from "react";
import { BackendError, backendRequest, clearAuthToken, getAuthToken, setAuthToken } from "@/lib/backend";
import { initializeBackendData, resetBackendData } from "@/lib/localData";
import { AuthContext, type AccountResult, type AuthUser, type CollegeRegistrationInput, type CommunityRegistrationInput, type StudentRegistrationInput, type SignupInput } from "@/lib/authContext";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const token = getAuthToken();
    if (!token) {
      setLoading(false);
      return;
    }

    void backendRequest<AuthUser>("/api/auth/me")
      .then(async authenticatedUser => {
        await initializeBackendData();
        if (active) setUser(authenticatedUser);
      })
      .catch(cause => {
        if (cause instanceof BackendError && cause.status === 401) clearAuthToken();
        if (active) setError(cause instanceof Error ? cause.message : "Could not restore your session.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const expireSession = () => {
      clearAuthToken();
      resetBackendData();
      setUser(null);
      setError("Your session expired. Sign in again.");
    };
    window.addEventListener("lifelink-session-expired", expireSession);
    return () => window.removeEventListener("lifelink-session-expired", expireSession);
  }, []);

  const establishSession = async (result: AccountResult): Promise<AuthUser> => {
    setLoading(true);
    setError(null);
    setAuthToken(result.token);
    try {
      await initializeBackendData();
      setUser(result.user);
      return result.user;
    } catch (cause) {
      clearAuthToken();
      resetBackendData();
      throw cause;
    } finally {
      setLoading(false);
    }
  };

  const signIn = async (email: string, password: string) => {
    return establishSession(await backendRequest<AccountResult>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }));
  };

  const signUp = async (input: SignupInput) => {
    return establishSession(await backendRequest<AccountResult>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(input),
    }));
  };

  const registerCommunity = async (input: CommunityRegistrationInput) => {
    return establishSession(await backendRequest<AccountResult>("/api/auth/register-community", {
      method: "POST",
      body: JSON.stringify(input),
    }));
  };

  const signUpCollege = async (input: CollegeRegistrationInput) => {
    return establishSession(await backendRequest<AccountResult>("/api/auth/signup-college", {
      method: "POST",
      body: JSON.stringify(input),
    }));
  };

  const signUpStudent = async (input: StudentRegistrationInput) => {
    return establishSession(await backendRequest<AccountResult>("/api/auth/signup-student", {
      method: "POST",
      body: JSON.stringify(input),
    }));
  };

  const signOut = async () => {
    try {
      await backendRequest<void>("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
    } finally {
      clearAuthToken();
      resetBackendData();
      setUser(null);
      setError(null);
    }
  };

  const value = { user, loading, error, signIn, signUp, registerCommunity, signUpCollege, signUpStudent, signOut };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
