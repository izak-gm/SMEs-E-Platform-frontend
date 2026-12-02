import React, { createContext, useContext, useEffect, useState } from "react";
import { jwtDecode } from "jwt-decode";
import type { AxiosError } from "axios";
import type { User, UserRole } from "../types/authTypes";
import api from "@/utils/axios";
import { useToast } from "@/hooks/use-toast";

export interface AuthContextType {
  user: User | null;
  setUser: (user: User | null) => void;
  registeruser: (email: string, password: string) => Promise<UserRole>;
  login: (email: string, password: string) => Promise<UserRole>;
  logout: () => void;
  isLoading: boolean;
  error: string | null;
}

// Claims put in the token by auth-service (JwtService.generateToken)
interface JwtClaims {
  id: string;
  email: string;
  roles: UserRole[];
  exp: number;
}

const TOKEN_KEY = "jwt";

export const AuthContext = createContext<AuthContextType | undefined>(
  undefined
);

/** Turns a token into a User, or throws if it is expired or has no role. */
const userFromToken = (token: string): User => {
  const decoded = jwtDecode<JwtClaims>(token);
  if (decoded.exp < Date.now() / 1000) {
    throw new Error("Token expired");
  }
  const role = decoded.roles?.[0];
  if (!role) {
    throw new Error("User has no role assigned");
  }
  return { id: decoded.id, email: decoded.email, role };
};

/** Prefers the backend's {"message": "..."} body over axios' generic text. */
const errorMessageFrom = (err: unknown, fallback: string): string => {
  const axiosErr = err as AxiosError<{ message?: string }>;
  const serverMessage = axiosErr?.response?.data?.message;
  if (serverMessage) return serverMessage;
  if (axiosErr?.response?.status === 401) return "Invalid email or password.";
  if (axiosErr?.response?.status === 409)
    return "An account with this email already exists.";
  if (axiosErr?.code === "ERR_NETWORK")
    return "Cannot reach the server. Is the gateway running?";
  if (err instanceof Error && err.message) return err.message;
  return fallback;
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(true);
  const { toast } = useToast();

  // Restore the session from a stored token on page load
  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) {
      try {
        setUser(userFromToken(token));
      } catch (err) {
        console.error("Invalid or expired token:", err);
        localStorage.removeItem(TOKEN_KEY);
      }
    }
    setInitializing(false);
  }, []);

  /** Shared flow for login and register: both return {"token": "..."}. */
  const authenticate = async (
    endpoint: "auth/login" | "auth/register",
    email: string,
    password: string,
    successText: string,
    fallbackError: string
  ): Promise<UserRole> => {
    setIsLoading(true);
    setError(null);
    localStorage.removeItem(TOKEN_KEY);

    try {
      const response = await api.post<{ token?: string }>(endpoint, {
        email,
        password,
      });
      const token = response.data.token;
      if (!token || token.split(".").length !== 3) {
        throw new Error("No valid token received from server");
      }

      const loggedInUser = userFromToken(token);
      localStorage.setItem(TOKEN_KEY, token);
      setUser(loggedInUser);

      toast({
        title: "Success",
        description: `${successText} as ${loggedInUser.role.replace("ROLE_", "").toLowerCase()}.`,
        variant: "success",
      });
      return loggedInUser.role;
    } catch (err) {
      console.error(`${endpoint} failed:`, err);
      const message = errorMessageFrom(err, fallbackError);
      setError(message);
      toast({ title: "Error", description: message, variant: "error" });
      throw new Error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const login = (email: string, password: string) =>
    authenticate(
      "auth/login",
      email,
      password,
      "Signed in",
      "Login failed. Please check your credentials."
    );

  const registeruser = (email: string, password: string) =>
    authenticate(
      "auth/register",
      email,
      password,
      "Account created. Signed in",
      "Registration failed. Please try again."
    );

  const logout = () => {
    setUser(null);
    setError(null);
    localStorage.removeItem(TOKEN_KEY);
    toast({
      title: "Success",
      description: "Logged out successfully!",
      variant: "success",
    });
  };

  return (
    <AuthContext.Provider
      value={{ user, setUser, registeruser, login, logout, isLoading, error }}
    >
      {/* Wait until the stored token is checked, so a page refresh does not
          briefly treat a signed-in user as signed out and redirect them */}
      {initializing ? null : children}
    </AuthContext.Provider>
  );
};

// Custom hook
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
};
