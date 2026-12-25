import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { api, clearStoredTokens, extractErrorMessage, getStoredTokens, setStoredTokens } from '../services/api';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  roles: string[];
  ownerId?: string | null;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
}

interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  initialized: boolean;
}

const initialState: AuthState = {
  user: null,
  loading: false,
  initialized: false,
};

export const fetchCurrentUser = createAsyncThunk('auth/me', async (_, { rejectWithValue }) => {
  const { accessToken } = getStoredTokens();
  if (!accessToken) return null;
  try {
    const res = await api.get('/auth/me');
    return res.data.data as AuthUser;
  } catch {
    clearStoredTokens();
    return rejectWithValue(null);
  }
});

export const loginUser = createAsyncThunk(
  'auth/login',
  async (payload: { identifier?: string; email?: string; password: string }, { rejectWithValue }) => {
    try {
      const res = await api.post('/auth/login', {
        identifier: (payload.identifier ?? payload.email ?? '').trim(),
        password: payload.password,
      });
      const { accessToken, refreshToken, user } = res.data.data;
      setStoredTokens(accessToken, refreshToken);
      return user as AuthUser;
    } catch (err) {
      return rejectWithValue(extractErrorMessage(err));
    }
  },
);

export const registerUser = createAsyncThunk(
  'auth/register',
  async (payload: { fullName: string; email: string; phone: string; password: string }, { rejectWithValue }) => {
    try {
      const res = await api.post('/auth/register', payload);
      const { accessToken, refreshToken, user } = res.data.data;
      setStoredTokens(accessToken, refreshToken);
      return user as AuthUser;
    } catch (err) {
      return rejectWithValue(extractErrorMessage(err));
    }
  },
);

export const logoutUser = createAsyncThunk('auth/logout', async () => {
  try {
    await api.post('/auth/logout');
  } finally {
    clearStoredTokens();
  }
});

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchCurrentUser.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchCurrentUser.fulfilled, (state, action) => {
        state.user = action.payload;
        state.loading = false;
        state.initialized = true;
      })
      .addCase(fetchCurrentUser.rejected, (state) => {
        state.user = null;
        state.loading = false;
        state.initialized = true;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.user = action.payload;
        state.initialized = true;
      })
      .addCase(registerUser.fulfilled, (state, action) => {
        state.user = action.payload;
        state.initialized = true;
      })
      .addCase(logoutUser.fulfilled, (state) => {
        state.user = null;
      });
  },
});

export default authSlice.reducer;
