"use client";

import * as React from "react";
import { ApiError, apiRequest, setStoredAuthToken } from "@/lib/api-client";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  createdAt?: string;
  profile?: {
    headline?: string | null;
    location?: string | null;
    targetRole?: string | null;
  } | null;
  _count?: {
    notifications?: number;
    emailMessages?: number;
  };
}

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (fullName: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);

  const refreshUser = React.useCallback(async () => {
    try {
      const me = await apiRequest<AuthUser>("/auth/me");
      setUser(me);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = async (email: string, password: string) => {
    const res = await apiRequest<{ user: AuthUser; token?: string }>(
      "/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ email, password }),
      }
    );
    if (res.token) setStoredAuthToken(res.token);
    setUser(res.user);
    await refreshUser();
  };

  const register = async (
    fullName: string,
    email: string,
    password: string
  ) => {
    const res = await apiRequest<{ user: AuthUser; token?: string }>(
      "/auth/register",
      {
        method: "POST",
        body: JSON.stringify({ fullName, email, password }),
      }
    );
    if (res.token) setStoredAuthToken(res.token);
    setUser(res.user);
    await refreshUser();
  };

  const logout = async () => {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } finally {
      setStoredAuthToken(null);
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{ user, isLoading, login, register, logout, refreshUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
