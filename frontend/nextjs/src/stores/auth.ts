import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

interface UserProfile {
  id: string;
  mobileNumber: string;
  displayName: string;
  avatarUrl?: string;
}

interface AuthState {
  token: string | null;
  user: UserProfile | null;
  isAuthenticated: boolean;
  
  // Actions
  login: (token: string, user: UserProfile) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      isAuthenticated: false,

      login: (token, user) => {
        // No cookie here on purpose: cookies are shared by every tab on this
        // origin and can't be scoped per tab. The token lives only in this
        // store, persisted to sessionStorage (see below), which IS per-tab.
        set({ token, user, isAuthenticated: true });
      },

      logout: () => {
        set({ token: null, user: null, isAuthenticated: false });
      },
    }),
    {
      name: 'foodgrid-customer-auth',
      storage: createJSONStorage(() => sessionStorage),
    }
  )
);
