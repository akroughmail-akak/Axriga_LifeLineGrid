import { createContext, useContext } from "react";

export type AuthRole =
  | "admin"
  | "hospital"
  | "donor"
  | "college"
  | "student"
  | "ambulance_driver"
  | "traffic_officer";

export type AuthUser = {
  id: string;
  email: string;
  displayName: string;
  role: AuthRole;
  hospitalId: string | null;
  donorId: string | null;
  accountName: string | null;
  collegeName: string | null;
  district: string | null;
  studentId: string | null;
};

export type AccountResult = { token: string; user: AuthUser };
export type SignupInput = {
  email: string;
  password: string;
  role: AuthRole;
  hospitalId?: string;
  donorId?: string;
};

export type CommunityRegistrationInput = {
  password: string;
  name: string;
  bloodGroup: string;
  sex: "male" | "female";
  lastDonationDate?: string;
  neverDonated: boolean;
  consent: boolean;
  area: string;
  hospitalId: "nrp" | "fims" | "abirami";
  mobile: string;
};

export type CollegeRegistrationInput = {
  accountName: string;
  password: string;
  collegeName: string;
  district: "Coimbatore" | "Chennai";
};

export type StudentRegistrationInput = {
  name: string;
  password: string;
  collegeName: string;
  bloodGroup: "A+" | "A-" | "B+" | "B-" | "O+" | "O-" | "AB+" | "AB-";
  department: string;
  mobile: string;
};

export type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  error: string | null;
  signIn: (email: string, password: string) => Promise<AuthUser>;
  signUp: (input: SignupInput) => Promise<AuthUser>;
  registerCommunity: (input: CommunityRegistrationInput) => Promise<AuthUser>;
  signUpCollege: (input: CollegeRegistrationInput) => Promise<AuthUser>;
  signUpStudent: (input: StudentRegistrationInput) => Promise<AuthUser>;
  signOut: () => Promise<void>;
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider.");
  return context;
}

export function getRoleHome(user: AuthUser): string {
  if (user.role === "hospital") return `/hospital/${user.hospitalId}`;
  if (user.role === "donor") return "/donor/inbox";
  if (user.role === "college") return "/college/dashboard";
  if (user.role === "student") return "/student/blood-required";
  if (user.role === "ambulance_driver") return "/ambulance";
  if (user.role === "traffic_officer") return "/traffic";
  return "/dashboard";
}
